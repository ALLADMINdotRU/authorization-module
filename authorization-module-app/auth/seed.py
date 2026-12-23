# ═══════════════════════════════════════════════════════════════
# auth/seed.py
# ═══════════════════════════════════════════════════════════════
"""
Seed-скрипт: создаёт стандартные роли, встроенную группу users и администратора.

Безопасен для многократного запуска — проверяет существование
перед созданием (если роль/группа/пользователь уже есть — не создаёт заново).

Роли назначаются пользователям напрямую (user_roles); группа users — это
оргструктура «все пользователи» (прав не даёт).
"""

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from .models import User, Role, Group
from .constants import (
    BUILTIN_ADMIN_USERNAME,
    ADMIN_ROLE_NAME,
    DEFAULT_ROLE_NAME,
    DEFAULT_GROUP_NAME,
)

logger = logging.getLogger(__name__)


async def seed_defaults(db: AsyncSession):
    """
    Создать стандартные роли, группу users и администратора.

    Args:
        db: асинхронная сессия БД (передаётся из startup)

    Логика:
    1. Создать роли admin и user, если их нет
    2. Создать встроенную группу users (все пользователи), если её нет
    3. Создать пользователя admin/admin с ролью admin (и в группе users)
    """

    # ═══════════════════════════════════════════════════════════
    # ШАГ 1. Стандартные роли
    # ═══════════════════════════════════════════════════════════
    default_roles = {
        ADMIN_ROLE_NAME: "Администратор системы",
        DEFAULT_ROLE_NAME: "Обычный пользователь",
    }

    for role_name, role_desc in default_roles.items():
        result = await db.execute(select(Role).where(Role.name == role_name))
        if not result.scalar_one_or_none():
            db.add(Role(name=role_name, description=role_desc))
            logger.info("Создана роль: %s", role_name)

    # flush() — чтобы роли получили id до следующих шагов
    await db.flush()

    # ═══════════════════════════════════════════════════════════
    # ШАГ 2. Встроенная группа users (все пользователи; ролей не даёт)
    # ═══════════════════════════════════════════════════════════
    users_group = (
        await db.execute(select(Group).where(Group.name == DEFAULT_GROUP_NAME))
    ).scalar_one_or_none()

    if not users_group:
        users_group = Group(
            name=DEFAULT_GROUP_NAME,
            description="Пользователи системы",
            is_builtin=True,
        )
        db.add(users_group)
        logger.info("Создана группа: %s", DEFAULT_GROUP_NAME)
        await db.flush()

    # ═══════════════════════════════════════════════════════════
    # ШАГ 3. Роли (теперь они точно существуют)
    # ═══════════════════════════════════════════════════════════
    admin_role = (
        await db.execute(select(Role).where(Role.name == ADMIN_ROLE_NAME))
    ).scalar_one_or_none()

    # ═══════════════════════════════════════════════════════════
    # ШАГ 4. Администратор
    # ═══════════════════════════════════════════════════════════
    result = await db.execute(
        select(User)
        .where(User.username == BUILTIN_ADMIN_USERNAME)
        .options(selectinload(User.roles), selectinload(User.groups))
    )
    admin = result.scalar_one_or_none()

    if not admin:
        admin = User(
            username=BUILTIN_ADMIN_USERNAME,
            email="admin@localhost",
            full_name="Администратор",
            auth_method="local",
            is_active=True,
        )
        admin.set_password("admin")          # пароль: admin

        if admin_role:
            admin.roles.append(admin_role)
        if users_group:
            admin.groups.append(users_group)

        db.add(admin)
        logger.info("Создан администратор (admin / admin)")
    else:
        # Существующий админ: гарантируем роль admin и членство в users
        if admin_role and not admin.has_role(ADMIN_ROLE_NAME):
            admin.roles.append(admin_role)
            logger.info("Роль '%s' назначена существующему администратору", ADMIN_ROLE_NAME)

        if users_group and not any(g.id == users_group.id for g in admin.groups):
            admin.groups.append(users_group)

    # ═══════════════════════════════════════════════════════════
    # ШАГ 5. Сохраняем всё
    # ═══════════════════════════════════════════════════════════
    await db.commit()
    logger.info("Seed-данные применены")
