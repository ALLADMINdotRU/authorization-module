# ═══════════════════════════════════════════════════════════════
# auth/services/role_service.py
# ═══════════════════════════════════════════════════════════════
"""
Сервис управления ролями (CRUD).

ВСЕ функции асинхронные (async def), сессия db приходит параметром.
В роутере это выглядит так:
    db: AsyncSession = Depends(get_db)
    roles = await role_service.get_all_roles(db)
"""
import logging

from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..constants import ADMIN_ROLE_NAME, DEFAULT_ROLE_NAME
from ..models import Role, User
from ..exceptions import (
    RoleAlreadyExists,
    RoleBuiltin,
    RoleInUse,
    UnknownPermission,
    UserNotFound,
    CannotRemoveLastAdmin,
)
from . import permission_service

# Системные роли: их нельзя переименовать/удалить (иначе сломается аксиома
# админа или назначение роли по умолчанию новым пользователям).
PROTECTED_ROLE_NAMES = {ADMIN_ROLE_NAME, DEFAULT_ROLE_NAME}

logger = logging.getLogger(__name__)   # логгер "auth.services.role_service"


# ═══════════════════════════════════════════════════════════════
# СПИСОК РОЛЕЙ (с пагинацией)
# ═══════════════════════════════════════════════════════════════
async def get_all_roles(
        db: AsyncSession,
        page: int = 1,
        limit: int = 20,
        sort_by: str = "id",
        sort_order: str = "asc",
        ) -> tuple[list[Role], int]:
    """
    Возвращает страницу ролей + общее количество.

    Args:
        db: сессия БД
        page: номер страницы (начиная с 1)
        limit: размер страницы
        sort_by: поле сортировки — любая колонка таблицы roles ("id", "name", "description")
        sort_order: направление — "asc" или "desc"

    Returns:
        (items, total)
    """

    # ── 1. Общее количество ──
    total = (await db.execute(select(func.count()).select_from(Role))).scalar() or 0

    # ── 2. Сортировка (безопасно: только реальные колонки) ──
    column = Role.__table__.columns.get(sort_by, Role.__table__.columns["id"])
    order = column.desc() if sort_order.lower() == "desc" else column.asc()

    # ── 3. Страница ──
    query = (
        select(Role)
        .order_by(order)
        .offset((page - 1) * limit)
        .limit(limit)
    )
    items = list((await db.execute(query)).scalars().all())

    return items, total


async def get_role_by_id(db: AsyncSession, role_id: int) -> Role | None:
    """
    Найти роль по ID (с подгруженными пользователями роли).

    Важно: select + populate_existing, а не db.get. Роль может уже лежать
    в identity map сессии (например, загружена как current_user.roles) — тогда
    db.get(options=...) не перечитает связи, и role.users упадёт с
    MissingGreenlet в async.

    Args:
        db: сессия БД
        role_id: id роли

    Returns:
        Role или None, если не найдена
    """
    result = await db.execute(
        select(Role)
        .where(Role.id == role_id)
        .options(selectinload(Role.users))
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def create_role(db: AsyncSession, name: str, description: str | None = None) -> Role:
    """
    Создать новую роль.

    Raises:
        ValueError: если роль с таким именем уже существует
    """
    # Проверяем уникальность
    result = await db.execute(select(Role).where(Role.name == name))
    if result.scalar_one_or_none():
        raise RoleAlreadyExists(name)

    # Создаём объект (пока в памяти, не в БД)
    role = Role(name=name, description=description)

    # Добавляем в сессию
    db.add(role)
    try:
        # Фиксируем (сохраняем в БД) — в async нужен await!
        await db.commit()
    except IntegrityError:
        # защита от «гонки»: имя занято между проверкой и вставкой
        await db.rollback()
        logger.error("Дубликат при создании роли '%s'", name)
        raise RoleAlreadyExists(name)
    
    logger.info("Создана роль '%s' (id=%s)", role.name, role.id)
    return role


async def update_role(db: AsyncSession, role: Role, **kwargs) -> Role:
    """
    Обновить роль (переданными полями).

    Системные роли (admin, user) переименовать нельзя — иначе сломается
    аксиома «администратор имеет все права» или роль по умолчанию для новых
    пользователей (имена ищутся по константам). Описание менять можно.

    Raises:
        RoleBuiltin: попытка переименовать системную роль
        RoleAlreadyExists: новое имя уже занято
    """
    # ── Защита системных ролей от переименования ──
    new_name = kwargs.get("name")
    if role.name in PROTECTED_ROLE_NAMES and new_name is not None and new_name != role.name:
        logger.warning("Попытка переименовать системную роль '%s' → '%s'", role.name, new_name)
        raise RoleBuiltin(role.name)

    for field, value in kwargs.items():
        if hasattr(role, field) and value is not None:                  # проверяем что есть поле и оно заполнено,
            setattr(role, field, value)                                 # то присваиваем новое значение полю объекта
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        logger.error("Дубликат имени при обновлении роли id=%s", role.id)
        raise RoleAlreadyExists(role.name)

    logger.info("Обновлена роль '%s' (id=%s)", role.name, role.id)
    return role



async def delete_role(db: AsyncSession, role: Role) -> None:
    """
    Удалить роль.

    Системную роль (admin, user) удалить нельзя — RoleBuiltin.

    Raises:
        RoleBuiltin: попытка удалить системную роль
        RoleInUse: роль ещё назначена пользователям
    """
    # ── Защита системных ролей от удаления ──
    if role.name in PROTECTED_ROLE_NAMES:
        logger.warning("Попытка удалить системную роль '%s' (id=%s)", role.name, role.id)
        raise RoleBuiltin(role.name)

    # ── Роль, назначенная пользователям, не удаляется (RoleInUse) ──
    # Проверяем явно: ORM сам удалил бы связи в user_roles и роль пропала бы
    # «тихо», лишив пользователей прав.
    if role.users:
        logger.warning("Попытка удалить роль '%s' (id=%s), которая назначена пользователям", role.name, role.id)
        raise RoleInUse(role.name)

    try:
        await db.delete(role)
        await db.commit()
    except IntegrityError:
        # защита от гонки: роль успели назначить пользователям между проверкой и удалением
        await db.rollback()
        logger.warning("Попытка удалить роль '%s' (id=%s), которая используется", role.name, role.id)
        raise RoleInUse(role.name)

    logger.warning("Удалена роль '%s' (id=%s)", role.name, role.id)


async def validate_permissions(db: AsyncSession, permissions: list[str]) -> None:
    """
    Проверить, что все имена прав есть в каталоге permissions.

    Зачем: если в роль записать опечатку ("auth.users.vie"), она молча
    сохранится, но никогда не сработает — админ подумает, что доступ выдан.
    Лучше сразу вернуть 400 со списком неизвестных имён.

    Args:
        db: сессия БД
        permissions: список имён прав "namespace.resource.action"

    Raises:
        UnknownPermission: если хотя бы одно имя не существует в каталоге
    """
    if not permissions:
        return

    known = await permission_service.get_known_permission_names(db)
    unknown = sorted(set(permissions) - known)
    if unknown:
        logger.warning("Неизвестные права в запросе: %s", unknown)
        raise UnknownPermission(unknown)


async def set_permissions(db: AsyncSession, role: Role, permissions: list[str]) -> Role:
    """
    Сохранить список прав роли.

    Перед сохранением имена прав сверяются с каталогом permissions.

    Args:
        db: сессия БД
        role: роль
        permissions: список строк "auth.users.view", ...

    Raises:
        UnknownPermission: если есть имена, которых нет в каталоге

    Returns:
        Role — обновлённая роль
    """
    await validate_permissions(db, permissions)

    role.set_permissions(permissions)   # модель меняет поле
    await db.commit()                   # сервис фиксирует
    await db.refresh(role)

    logger.info("Права роли '%s' обновлены (%d прав)", role.name, len(permissions))
    return role


# ═══════════════════════════════════════════════════════════════
# НАЗНАЧЕНИЕ ПОЛЬЗОВАТЕЛЕЙ РОЛИ (обратная сторона user_roles)
# ═══════════════════════════════════════════════════════════════
async def set_role_users(db: AsyncSession, role: Role, user_ids: list[int]) -> Role:
    """
    Заменить состав пользователей роли списком user_ids (полностью).

    Меняется только членство в ЭТОЙ роли; другие роли пользователей не
    затрагиваются. Защита: у роли администратора должен остаться хотя бы
    один активный неудалённый пользователь — иначе система останется без
    администраторов.

    Args:
        db: асинхронная сессия БД
        role: роль, чьих пользователей меняем
        user_ids: список id пользователей, которые должны иметь эту роль

    Raises:
        UserNotFound: если хотя бы один user_id не существует в БД
        CannotRemoveLastAdmin: попытка оставить роль admin без активных админов

    Returns:
        Role — роль с обновлённым списком пользователей (перечитана из БД)
    """
    # ── 1. Загружаем пользователей и проверяем, что ВСЕ существуют ──
    if user_ids:
        result = await db.execute(select(User).where(User.id.in_(user_ids)))
        users = list(result.scalars().all())
    else:
        users = []

    found_ids = {u.id for u in users}
    missing = sorted(set(user_ids) - found_ids)
    if missing:
        raise UserNotFound(missing[0])

    # ── 2. Защита: роль admin не должна остаться без активных пользователей ──
    if role.name == ADMIN_ROLE_NAME:
        remaining_admins = [u for u in users if u.is_active and not u.is_deleted]
        if not remaining_admins:
            logger.warning(
                "Попытка оставить роль '%s' без активных администраторов", role.name,
            )
            raise CannotRemoveLastAdmin()

    # ── 3. Заменяем состав роли ──
    role.users = users
    await db.commit()

    logger.info("Пользователи роли '%s' (id=%s) обновлены: %s", role.name, role.id, user_ids)
    return await get_role_by_id(db, role.id)

