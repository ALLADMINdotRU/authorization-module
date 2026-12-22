# ═══════════════════════════════════════════════════════════════
# auth/services/group_service.py
# ═══════════════════════════════════════════════════════════════
"""
Сервис управления группами (CRUD).

ВСЕ функции асинхронные (async def), сессия db приходит параметром.
В роутере это выглядит так:
    db: AsyncSession = Depends(get_db)
    groups = await group_service.get_all_groups(db)
"""
import logging

from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..constants import ADMIN_ROLE_NAME, ADMIN_GROUP_NAME
from ..models import Group, Role, User
from ..exceptions import (
    GroupAlreadyExists,
    GroupBuiltin,
    RoleNotFound,
    UserNotFound,
    CannotRemoveAdminRole,
    CannotRemoveLastAdmin,
)

logger = logging.getLogger(__name__)


# ═══════════════════════════════════════════════════════════════
# СПИСОК ГРУПП (с пагинацией)
# ═══════════════════════════════════════════════════════════════
async def get_all_groups(
        db: AsyncSession,
        page: int = 1,
        limit: int = 20,
        sort_by: str = "id",
        sort_order: str = "asc",
        ) -> tuple[list[Group], int]:
    """
    Возвращает страницу групп + общее количество.

    Args:
        db: сессия БД
        page: номер страницы (начиная с 1)
        limit: размер страницы
        sort_by: поле сортировки — любая колонка таблицы groups
        sort_order: направление — "asc" или "desc"

    Returns:
        (items, total)
    """
    total = (await db.execute(select(func.count()).select_from(Group))).scalar() or 0

    # Безопасная сортировка: берём колонку ПО ИМЕНИ (не подставляем строку из запроса в SQL)
    column = Group.__table__.columns.get(sort_by, Group.__table__.columns["id"])
    order = column.desc() if sort_order.lower() == "desc" else column.asc()

    query = (
        select(Group)
        .order_by(order)
        .offset((page - 1) * limit)
        .limit(limit)
    )
    items = list((await db.execute(query)).scalars().all())

    return items, total


# ═══════════════════════════════════════════════════════════════
# ПОЛУЧЕНИЕ ГРУППЫ ПО ID
# ═══════════════════════════════════════════════════════════════
async def get_group_by_id(db: AsyncSession, group_id: int) -> Group | None:
    """
    Найти группу по ID (с подгруженными ролями и участниками).

    Args:
        db: сессия БД
        group_id: id группы

    Returns:
        Group или None, если не найдена
    """
    return await db.get(
        Group,
        group_id,
        options=[selectinload(Group.roles), selectinload(Group.users)],
    )


# ═══════════════════════════════════════════════════════════════
# СОЗДАНИЕ ГРУППЫ
# ═══════════════════════════════════════════════════════════════
async def create_group(db: AsyncSession, name: str, description: str | None = None) -> Group:
    """
    Создать новую группу.

    Args:
        db: сессия БД
        name: имя группы (уникальное)
        description: описание (опционально)

    Raises:
        GroupAlreadyExists: если группа с таким именем уже есть

    Returns:
        Group — созданная группа
    """
    result = await db.execute(select(Group).where(Group.name == name))
    if result.scalar_one_or_none():
        raise GroupAlreadyExists(name)

    group = Group(name=name, description=description)
    db.add(group)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        logger.error("Дубликат при создании группы '%s'", name)
        raise GroupAlreadyExists(name)

    logger.info("Создана группа '%s' (id=%s)", group.name, group.id)
    return group


# ═══════════════════════════════════════════════════════════════
# ОБНОВЛЕНИЕ ГРУППЫ
# ═══════════════════════════════════════════════════════════════
async def update_group(db: AsyncSession, group: Group, **kwargs) -> Group:
    """
    Обновить группу (переданными полями).

    Системную группу (is_builtin=True) нельзя переименовать —
    бросаем GroupBuiltin, если пришло поле name. Описание менять можно.

    Args:
        db: сессия БД
        group: группа
        **kwargs: поля для обновления (только переданные клиентом)

    Raises:
        GroupBuiltin: попытка переименовать системную группу
        GroupAlreadyExists: новое имя уже занято

    Returns:
        Group — обновлённая группа
    """
    if group.is_builtin and kwargs.get("name") is not None:
        raise GroupBuiltin(group.name)

    for field, value in kwargs.items():
        if hasattr(group, field) and value is not None:
            setattr(group, field, value)

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        logger.error("Дубликат имени при обновлении группы id=%s", group.id)
        raise GroupAlreadyExists(group.name)

    logger.info("Обновлена группа '%s' (id=%s)", group.name, group.id)
    return group


# ═══════════════════════════════════════════════════════════════
# УДАЛЕНИЕ ГРУППЫ
# ═══════════════════════════════════════════════════════════════
async def delete_group(db: AsyncSession, group: Group) -> None:
    """
    Удалить группу.

    Системную группу (is_builtin=True) удалить нельзя — GroupBuiltin.
    У обычной группы сначала очищаем связи (участники и роли), затем удаляем:
    пользователи не удаляются, а просто «выпадают» из группы.

    Args:
        db: сессия БД
        group: группа

    Raises:
        GroupBuiltin: попытка удалить системную группу
    """
    if group.is_builtin:
        raise GroupBuiltin(group.name)

    group.users.clear()
    group.roles.clear()
    await db.delete(group)
    await db.commit()

    logger.warning("Удалена группа '%s' (id=%s)", group.name, group.id)


# ═══════════════════════════════════════════════════════════════
# НАЗНАЧЕНИЕ РОЛЕЙ ГРУППЕ
# ═══════════════════════════════════════════════════════════════
async def set_group_roles(db: AsyncSession, group: Group, role_ids: list[int]) -> Group:
    """
    Заменить роли группы списком role_ids (полностью).

    Защита: с группы администраторов (ADMIN_GROUP_NAME) нельзя снять роль
    администратора (ADMIN_ROLE_NAME) — иначе система может остаться без админов.

    Args:
        db: сессия БД
        group: группа, чьи роли меняем
        role_ids: список id ролей

    Raises:
        RoleNotFound: если хотя бы один role_id не существует
        CannotRemoveAdminRole: попытка снять роль админа с группы админов

    Returns:
        Group — группа с обновлёнными ролями (перечитана из БД)
    """
    result = await db.execute(select(Role).where(Role.id.in_(role_ids)))
    roles = list(result.scalars().all())

    found_ids = {r.id for r in roles}
    missing = sorted(set(role_ids) - found_ids)
    if missing:
        raise RoleNotFound(missing[0])

    # ── Защита: нельзя снять роль администратора с группы администраторов ──
    if group.name == ADMIN_GROUP_NAME:
        admin_role = next((r for r in group.roles if r.name == ADMIN_ROLE_NAME), None)
        if admin_role is not None and admin_role.id not in role_ids:
            logger.warning("Попытка снять роль '%s' с группы '%s'", ADMIN_ROLE_NAME, group.name)
            raise CannotRemoveAdminRole()

    group.roles = roles
    await db.commit()

    logger.info("Роли группы '%s' (id=%s) обновлены: %s", group.name, group.id, role_ids)
    return await get_group_by_id(db, group.id)


# ═══════════════════════════════════════════════════════════════
# НАЗНАЧЕНИЕ УЧАСТНИКОВ ГРУППЕ
# ═══════════════════════════════════════════════════════════════
async def set_group_users(db: AsyncSession, group: Group, user_ids: list[int]) -> Group:
    """
    Заменить участников группы списком user_ids (полностью).

    Защита: в группе администраторов (ADMIN_GROUP_NAME), если у неё есть
    роль администратора, должен остаться хотя бы один активный админ —
    иначе система останется без администраторов.

    Args:
        db: сессия БД
        group: группа, чьих участников меняем
        user_ids: список id пользователей

    Raises:
        UserNotFound: если хотя бы один user_id не существует
        CannotRemoveLastAdmin: попытка оставить группу админов без активных админов

    Returns:
        Group — группа с обновлёнными участниками (перечитана из БД)
    """
    result = await db.execute(select(User).where(User.id.in_(user_ids)))
    users = list(result.scalars().all())

    found_ids = {u.id for u in users}
    missing = sorted(set(user_ids) - found_ids)
    if missing:
        raise UserNotFound(missing[0])

    # ── Защита: группа администраторов не должна остаться без активных админов ──
    has_admin_role = any(r.name == ADMIN_ROLE_NAME for r in group.roles)
    if group.name == ADMIN_GROUP_NAME and has_admin_role:
        remaining_admins = [u for u in users if u.is_active and not u.is_deleted]
        if not remaining_admins:
            logger.warning("Попытка оставить группу '%s' без активных администраторов", group.name)
            raise CannotRemoveLastAdmin()

    group.users = users
    await db.commit()

    logger.info("Участники группы '%s' (id=%s) обновлены: %s", group.name, group.id, user_ids)
    return await get_group_by_id(db, group.id)
