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

from ..models import User, Role
from ..exceptions import UserAlreadyExists, RoleNotFound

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
    query = select(User).order_by(order)
    if not include_deleted:
        query = query.where(~User.is_deleted)

    # offset — сколько записей ПРОПУСТИТЬ (для 2-й страницы пропускаем 20)
    # limit  — сколько записей ВЗЯТЬ
    query = query.offset((page - 1) * limit).limit(limit)

    result = await db.execute(query)
    items = list(result.scalars().all())

    return items, total


async def get_user_by_id(db: AsyncSession, user_id: int) -> User | None:
    """Найти пользователя по ID (с подгруженными ролями)."""
    return await db.get(User, user_id, options=[selectinload(User.roles)])


async def get_user_by_username(db: AsyncSession, username: str) -> User | None:
    """Найти пользователя по логину."""
    result = await db.execute(select(User).where(User.username == username))
    return result.scalar_one_or_none()


async def create_user(db: AsyncSession, username: str, password: str | None = None, **kwargs) -> User:
    """
    Создать пользователя.

    Raises:
        ValueError: если пользователь с таким username уже существует
    """
    # Проверяем уникальность
    existing = await get_user_by_username(db, username)
    if existing:
        raise UserAlreadyExists(username)

    # Создаём объект (без пароля — передаётся отдельно)
    user = User(username=username, **kwargs)

    # Если пароль передан — хешируем его
    if password:
        user.set_password(password)

    db.add(user)

    # Назначаем роль "user" по умолчанию (если такая роль есть)
    default_role = (await db.execute(select(Role).where(Role.name == "user"))).scalar_one_or_none()
    if default_role:
        user.roles.append(default_role)
        
    try:
        await db.commit()
    except IntegrityError:          # Дубликат email (или гонка с username) → откатываем и отдаём 400
        await db.rollback()
        logger.error("Дубликат email/username при создании пользователя '%s'", username)
        raise UserAlreadyExists(username)

    await db.refresh(user)      # refresh — перечитать объект из БД (получить id, created_at)
    logger.info("Создан пользователь '%s' (id=%s)", username, user.id)
    return user


async def update_user(db: AsyncSession, user: User, **kwargs) -> User:
    """Обновить пользователя (переданными полями)."""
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
# Мягкое удаление пользователя.
# ═══════════════════════════════════════════════════════════════
async def delete_user(db: AsyncSession, user: User, deleted_by_user_id: int) -> None:
    """
    Не удаляет строку из БД физически, а помечает:
    - is_deleted = True
    - deleted_at = текущее время
    - deleted_by = id того, кто удалил
    - is_active = False (деактивируем)

    Args:
        db: сессия БД
        user: объект User для удаления
        deleted_by_user_id: id администратора, который удаляет (для аудита)
    """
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
# НАЗНАЧЕНИЕ РОЛЕЙ ПОЛЬЗОВАТЕЛЮ
# ═══════════════════════════════════════════════════════════════
async def set_user_roles(db: AsyncSession, user: User, role_ids: list[int]) -> User:
    """
    Заменить роли пользователя списком role_ids (полностью).

    Старый набор ролей полностью сбрасывается и заменяется новым.
    Используется при «назначении ролей» в админке (мультиселект/чекбоксы):
    фронт присылает итоговый список id — сервер делает его текущим.

    Args:
        db: асинхронная сессия БД
        user: пользователь, чьи роли меняем (роли должны быть уже загружены)
        role_ids: список id ролей, которые назначить (например [2, 4])

    Raises:
        RoleNotFound: если хотя бы один role_id не существует в БД

    Returns:
        User — пользователь с уже обновлённым списком ролей (перечитан из БД)
    """
    result = await db.execute(select(Role).where(Role.id.in_(role_ids)))    # Выбираем роли по переданным списку id ролей. Т.е. идет проверка существуют ли они (роли) или нет
    roles = list(result.scalars().all())

    # Проверяем, что ВСЕ запрошенные id существуют
    found_ids = {r.id for r in roles}
    missing = sorted(set(role_ids) - found_ids)
    if missing:
        raise RoleNotFound(missing[0])

    # 3. Привязываем эти роли к пользователю
    user.roles = roles          # заменяем связь целиком
    await db.commit()

    # Перечитываем с ролями — иначе после commit связь может быть не загружена
    logger.info("Роли пользователя '%s' (id=%s) обновлены: %s", user.username, user.id, role_ids)
    return await get_user_by_id(db, user.id)