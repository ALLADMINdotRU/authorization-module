# ═══════════════════════════════════════════════════════════════
# auth/services/user_service.py
# ═══════════════════════════════════════════════════════════════
"""
Сервис управления пользователями (CRUD).
"""
import logging

from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError                                       # для перехвата дубликатов логов
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..constants import (
    BUILTIN_ADMIN_USERNAME,
    ADMIN_ROLE_NAME,
    DEFAULT_ROLE_NAME,
    DEFAULT_GROUP_NAME,
)
from ..models import User, Group, Role
from ..exceptions import (
    UserAlreadyExists,
    GroupNotFound,
    RoleNotFound,
    CannotDeleteSelf,
    CannotDeleteBuiltinAdmin,
    CannotDeleteLastAdmin,
    CannotRemoveLastAdmin,
)

logger = logging.getLogger(__name__)                                            # логгер этого модуля ("auth.services.user_service")

async def get_all_users(
        db: AsyncSession, 
        include_deleted: bool = True,
        page: int = 1,
        limit: int = 20,
        sort_by: str = "id",
        sort_order: str = "asc",
        ) -> tuple[list[User], int]:
    """
    Возвращает ОДНУ страницу пользователей + общее количество.

    Args:
        db: сессия БД
        include_deleted: True = показать и удалённых, False = только активные
        page: номер страницы (начиная с 1)
        limit: размер страницы (сколько записей взять)
        sort_by: поле сортировки — любая колонка таблицы users ("id", "username", "email", "created_at", ...)
        sort_order: направление — "asc" (возрастание) или "desc" (убывание)

    Returns:
        кортеж (items, total):
            items — список User на текущей странице
            total — сколько пользователей ВСЕГО (для подсчёта числа страниц)
    """

    # ── 1. Считаем ОБЩЕЕ количество записей ──
    count_query = select(func.count()).select_from(User)                            
    if not include_deleted:
        count_query = count_query.where(~User.is_deleted)

    total = (await db.execute(count_query)).scalar() or 0

    # ── 2. Сортировка ──
    # Безопасно: берём колонку ПО ИМЕНИ из таблицы. Если поля нет —
    # fallback на "id". Подставлять строку из запроса прямо в
    # order_by нельзя (SQL-инъекция), поэтому ищем через __table__.columns.
    column = User.__table__.columns.get(sort_by, User.__table__.columns["id"])
    order = column.desc() if sort_order.lower() == "desc" else column.asc()

    # ── 3. Выбираем ТОЛЬКО нужную страницу ──
    query = select(User).options(
        selectinload(User.groups), selectinload(User.roles)
    ).order_by(order)
    if not include_deleted:
        query = query.where(~User.is_deleted)

    # offset — сколько записей ПРОПУСТИТЬ (для 2-й страницы пропускаем 20)
    # limit  — сколько записей ВЗЯТЬ
    query = query.offset((page - 1) * limit).limit(limit)

    result = await db.execute(query)
    items = list(result.scalars().all())

    return items, total


async def get_user_by_id(db: AsyncSession, user_id: int) -> User | None:
    """
    Найти пользователя по ID (с подгруженными группами и ролями).

    Важно: используем select + populate_existing, а не db.get.
    db.get(options=...) игнорирует options, если объект уже есть в identity map
    сессии (например, после db.refresh()) — связь остаётся недогруженной,
    и сериализация groups падает с MissingGreenlet.
    """
    result = await db.execute(
        select(User)
        .where(User.id == user_id)
        .options(selectinload(User.groups), selectinload(User.roles))
        .execution_options(populate_existing=True)
    )
    return result.scalar_one_or_none()


async def get_user_by_username(db: AsyncSession, username: str) -> User | None:
    """Найти пользователя по логину."""
    result = await db.execute(select(User).where(User.username == username))
    return result.scalar_one_or_none()


# ═══════════════════════════════════════════════════════════════
# ЗАГРУЗКА ГРУПП ПО СПИСКУ ID (с проверкой существования)
# ═══════════════════════════════════════════════════════════════
async def _get_groups_by_ids(db: AsyncSession, group_ids: list[int]) -> list[Group]:
    """
    Загрузить группы по списку id и проверить, что ВСЕ существуют.

    Args:
        db: сессия БД
        group_ids: список id групп

    Raises:
        GroupNotFound: если хотя бы один id не найден в БД

    Returns:
        список Group (пустой список, если group_ids пуст)
    """
    if not group_ids:
        return []

    # Группы — оргструктура (прав не дают), роли грузить не нужно
    result = await db.execute(select(Group).where(Group.id.in_(group_ids)))
    groups = list(result.scalars().all())

    # Проверяем, что ВСЕ запрошенные id существуют — иначе GroupNotFound(первый отсутствующий)
    found_ids = {g.id for g in groups}
    missing = sorted(set(group_ids) - found_ids)
    if missing:
        raise GroupNotFound(missing[0])

    return groups


# ═══════════════════════════════════════════════════════════════
# ЗАГРУЗКА РОЛЕЙ ПО СПИСКУ ID (с проверкой существования)
# ═══════════════════════════════════════════════════════════════
async def _get_roles_by_ids(db: AsyncSession, role_ids: list[int]) -> list[Role]:
    """
    Загрузить роли по списку id и проверить, что ВСЕ существуют.

    Args:
        db: сессия БД
        role_ids: список id ролей

    Raises:
        RoleNotFound: если хотя бы один id не найден в БД

    Returns:
        список Role (пустой список, если role_ids пуст)
    """
    if not role_ids:
        return []

    result = await db.execute(select(Role).where(Role.id.in_(role_ids)))
    roles = list(result.scalars().all())

    found_ids = {r.id for r in roles}
    missing = sorted(set(role_ids) - found_ids)
    if missing:
        raise RoleNotFound(missing[0])

    return roles


async def create_user(
    db: AsyncSession,
    username: str,
    password: str | None = None,
    group_ids: list[int] | None = None,
    role_ids: list[int] | None = None,
    **kwargs,
) -> User:
    """
    Создать пользователя.

    По умолчанию: пользователь ВСЕГДА попадает в группу "users" (оргструктура)
    и получает роль "user". Дополнительно можно назначить выбранные группы
    (group_ids) и роли (role_ids).

    Args:
        db: сессия БД
        username: логин (уникальный)
        password: пароль (для LDAP-пользователей не нужен)
        group_ids: список id дополнительных групп (None/[] = только "users")
        role_ids: список id дополнительных ролей (None/[] = только "user")
        **kwargs: остальные поля пользователя (email, full_name, auth_method, ...)

    Raises:
        UserAlreadyExists: если пользователь с таким username/email уже существует
        GroupNotFound: если хотя бы один group_id не существует в БД
        RoleNotFound: если хотя бы один role_id не существует в БД

    Returns:
        User — созданный пользователь с загруженными группами и ролями
    """
    # Проверяем уникальность
    existing = await get_user_by_username(db, username)
    if existing:
        raise UserAlreadyExists(username)

    # Группу "users", роль "user" и выбранные группы грузим ДО db.add(user):
    # после auto-flush объект станет постоянным, и обращение к user.groups/roles
    # вызовет ленивую загрузку → MissingGreenlet в async.
    default_group = (
        await db.execute(select(Group).where(Group.name == DEFAULT_GROUP_NAME))
    ).scalar_one_or_none()
    default_role = (
        await db.execute(select(Role).where(Role.name == DEFAULT_ROLE_NAME))
    ).scalar_one_or_none()
    selected_groups = await _get_groups_by_ids(db, group_ids or [])
    selected_roles = await _get_roles_by_ids(db, role_ids or [])

    # Создаём объект (без пароля — передаётся отдельно)
    user = User(username=username, **kwargs)

    # Если пароль передан — хешируем его
    if password:
        user.set_password(password)

    # Базовая "users" + выбранные группы. Сравниваем по id: ORM-объект из другого
    # запроса — это другой Python-объект, поэтому `group in groups` не сработает.
    selected_ids = {g.id for g in selected_groups}
    groups = list(selected_groups)
    if default_group and default_group.id not in selected_ids:
        groups.append(default_group)
    user.groups = groups

    # Роль "user" по умолчанию + выбранные роли (без дублей по id).
    # Роли теперь на пользователе, не на группе.
    roles = list(selected_roles)
    selected_role_ids = {r.id for r in roles}
    if default_role and default_role.id not in selected_role_ids:
        roles.append(default_role)
    user.roles = roles

    db.add(user)

    try:
        await db.commit()
    except IntegrityError:          # Дубликат email (или гонка с username) → откатываем и отдаём 400
        await db.rollback()
        logger.error("Дубликат email/username при создании пользователя '%s'", username)
        raise UserAlreadyExists(username)

    await db.refresh(user)      # refresh — перечитать объект из БД (получить id, created_at)
    logger.info(
        "Создан пользователь '%s' (id=%s), группы: %s, роли: %s",
        username, user.id, [g.name for g in groups], [r.name for r in roles],
    )

    # Возвращаем пользователя с загруженными группами (нужно для UserAdminRead)
    return await get_user_by_id(db, user.id) or user


async def update_user(db: AsyncSession, user: User, **kwargs) -> User:
    """
    Обновить пользователя (переданными полями).

    Защита: нельзя заблокировать (is_active=False) последнего активного
    администратора — иначе система останется без админов.

    Raises:
        CannotRemoveLastAdmin: попытка заблокировать последнего активного админа
        UserAlreadyExists: дубликат email/username
    """
    # ── Защита: нельзя деактивировать последнего активного администратора ──
    if kwargs.get("is_active") is False and user.is_admin():
        if await _count_other_active_admins(db, user.id) == 0:
            logger.warning("Попытка заблокировать последнего активного администратора '%s'", user.username)
            raise CannotRemoveLastAdmin()

    for field, value in kwargs.items():
        if hasattr(user, field) and value is not None:
            # Особый случай — пароль хешируем отдельно
            if field == "password" and value:
                user.set_password(value)
            else:
                setattr(user, field, value)

    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        logger.error("Дубликат email/username при обновлении пользователя id=%s", user.id)
        raise UserAlreadyExists(user.username)

    await db.refresh(user)
    logger.info("Обновлён пользователь '%s' (id=%s)", user.username, user.id)
    return user

# ═══════════════════════════════════════════════════════════════
# ПОДСЧЁТ ДРУГИХ АКТИВНЫХ АДМИНИСТРАТОРОВ (для защит от самоблокировки)
# ═══════════════════════════════════════════════════════════════
async def _count_other_active_admins(db: AsyncSession, exclude_user_id: int) -> int:
    """
    Посчитать активных администраторов, НЕ считая пользователя exclude_user_id.

    Args:
        db: сессия БД
        exclude_user_id: id пользователя, которого не учитываем (например, удаляемого)

    Returns:
        количество активных неудалённых пользователей с ролью администратора
    """
    return (await db.execute(
        select(func.count(func.distinct(User.id)))
        .select_from(User)
        .join(User.roles)
        .where(
            Role.name == ADMIN_ROLE_NAME,
            User.id != exclude_user_id,
            ~User.is_deleted,
            User.is_active,
        )
    )).scalar() or 0


# ═══════════════════════════════════════════════════════════════
# Мягкое удаление пользователя.
# ═══════════════════════════════════════════════════════════════
async def delete_user(db: AsyncSession, user: User, deleted_by_user_id: int) -> None:
    """
    Не удаляет строку из БД физически, а помечает:
    - is_deleted = True
    - deleted_at = текущее время
    - deleted_by = id того, кто удалил
    - is_active = False (деактивируем)

    Защита от опасных удалений:
    - нельзя удалить самого себя;
    - нельзя удалить встроенного администратора (username == "admin");
    - нельзя удалить последнего активного администратора.

    Args:
        db: сессия БД
        user: объект User для удаления (с загруженными группами и ролями)
        deleted_by_user_id: id администратора, который удаляет (для аудита)

    Raises:
        CannotDeleteSelf: попытка удалить собственную учётную запись
        CannotDeleteBuiltinAdmin: попытка удалить встроенного администратора
        CannotDeleteLastAdmin: попытка удалить последнего активного администратора
    """
    # ── 1. Нельзя удалить самого себя ──
    if user.id == deleted_by_user_id:
        logger.warning("Админ id=%s попытался удалить собственную учётную запись", deleted_by_user_id)
        raise CannotDeleteSelf()

    # ── 2. Встроенный администратор (username == "admin") защищён ──
    if user.username == BUILTIN_ADMIN_USERNAME:
        logger.warning("Попытка удалить встроенного администратора '%s'", user.username)
        raise CannotDeleteBuiltinAdmin(user.username)

    # ── 3. Нельзя удалить последнего активного администратора ──
    # user.is_admin() требует загруженных ролей (роутер грузит их в get_user_by_id)
    if user.is_admin():
        if await _count_other_active_admins(db, user.id) == 0:
            logger.warning("Попытка удалить последнего активного администратора '%s'", user.username)
            raise CannotDeleteLastAdmin()

    # soft_delete — метод модели User (см. models.py)
    # он сам проставляет все флаги
    user.soft_delete(deleted_by_user_id)

    # Сохраняем изменения
    await db.commit()

    # WARNING, а не INFO — удаление это «важное» событие для аудита
    logger.warning(
        "Пользователь '%s' (id=%s) удалён админом id=%s",
        user.username, user.id, deleted_by_user_id,
    )

# ═══════════════════════════════════════════════════════════════
# Восстановить удалённого пользователя.
# ═══════════════════════════════════════════════════════════════
async def restore_user(db: AsyncSession, user: User) -> User:
    """
    Сбрасывает флаги мягкого удаления:
    - is_deleted = False
    - deleted_at = None
    - deleted_by = None
    - is_active = True (возвращаем в активное состояние)

    Args:
        db: сессия БД
        user: объект User для восстановления
    """
    # restore — метод модели User (см. models.py)
    user.restore()

    # Сохраняем изменения
    await db.commit()
    await db.refresh(user)

    logger.info("Пользователь '%s' (id=%s) восстановлен", user.username, user.id)
    return user


# ═══════════════════════════════════════════════════════════════
# НАЗНАЧЕНИЕ ГРУПП ПОЛЬЗОВАТЕЛЮ
# ═══════════════════════════════════════════════════════════════
async def set_user_groups(db: AsyncSession, user: User, group_ids: list[int]) -> User:
    """
    Заменить группы пользователя списком group_ids (полностью).

    Старый набор групп полностью сбрасывается и заменяется новым.
    Группы — оргструктура (прав не дают), поэтому никаких защит по правам тут
    нет: роли пользователя меняются отдельно (set_user_roles).

    Args:
        db: асинхронная сессия БД
        user: пользователь, чьи группы меняем (группы должны быть уже загружены)
        group_ids: список id групп, которые назначить (например [1, 3])

    Raises:
        GroupNotFound: если хотя бы один group_id не существует в БД

    Returns:
        User — пользователь с уже обновлённым списком групп (перечитан из БД)
    """
    # Загружаем группы и проверяем, что ВСЕ запрошенные id существуют
    groups = await _get_groups_by_ids(db, group_ids)

    # Привязываем эти группы к пользователю (заменяем связь целиком)
    user.groups = groups
    await db.commit()

    # Перечитываем с группами — иначе после commit связь может быть не загружена
    logger.info("Группы пользователя '%s' (id=%s) обновлены: %s", user.username, user.id, group_ids)
    return await get_user_by_id(db, user.id)


# ═══════════════════════════════════════════════════════════════
# НАЗНАЧЕНИЕ РОЛЕЙ ПОЛЬЗОВАТЕЛЮ
# ═══════════════════════════════════════════════════════════════
async def set_user_roles(db: AsyncSession, user: User, role_ids: list[int]) -> User:
    """
    Заменить роли пользователя списком role_ids (полностью).

    Защита: нельзя снять роль администратора с последнего активного админа —
    иначе система останется без администраторов.

    Args:
        db: асинхронная сессия БД
        user: пользователь, чьи роли меняем (роли должны быть уже загружены)
        role_ids: список id ролей, которые назначить (например [1, 3])

    Raises:
        RoleNotFound: если хотя бы один role_id не существует в БД
        CannotRemoveLastAdmin: попытка снять роль admin с последнего активного админа

    Returns:
        User — пользователь с уже обновлённым списком ролей (перечитан из БД)
    """
    # Загружаем роли и проверяем, что ВСЕ запрошенные id существуют
    roles = await _get_roles_by_ids(db, role_ids)

    # ── Защита: последний активный админ не должен лишиться роли admin ──
    keeps_admin_role = any(r.name == ADMIN_ROLE_NAME for r in roles)
    if user.is_admin() and not keeps_admin_role:
        if await _count_other_active_admins(db, user.id) == 0:
            logger.warning(
                "Попытка снять роль администратора с последнего активного админа '%s'",
                user.username,
            )
            raise CannotRemoveLastAdmin()

    # Привязываем эти роли к пользователю (заменяем связь целиком)
    user.roles = roles
    await db.commit()

    logger.info("Роли пользователя '%s' (id=%s) обновлены: %s", user.username, user.id, role_ids)
    return await get_user_by_id(db, user.id)