# ═══════════════════════════════════════════════════════════════
# auth/seed.py
# ═══════════════════════════════════════════════════════════════
"""
Seed-скрипт: создаёт стандартные роли, группы и администратора при старте.

Безопасен для многократного запуска — проверяет существование
перед созданием (если роль/группа/пользователь уже есть — не создаёт заново).
"""

import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from .models import User, Role, Group
from .constants import BUILTIN_ADMIN_USERNAME, ADMIN_ROLE_NAME, ADMIN_GROUP_NAME

logger = logging.getLogger(__name__)

async def seed_defaults(db: AsyncSession):
    """
    Создать стандартные роли, группы и администратора.

    Args:
        db: асинхронная сессия БД (передаётся из startup)

    Логика:
    1. Создать роли admin и user, если их нет
    2. Создать группы admins (роль admin) и users (роль user), если их нет
    3. Создать пользователя admin/admin и положить его в группу admins
    """

    # ═══════════════════════════════════════════════════════════
    # ШАГ 1. Стандартные роли
    # ═══════════════════════════════════════════════════════════
    default_roles = {
        ADMIN_ROLE_NAME: "Администратор системы",
        "user": "Обычный пользователь",
    }

    for role_name, role_desc in default_roles.items():
        # Проверяем: есть ли уже такая роль?
        result = await db.execute(select(Role).where(Role.name == role_name))
        existing = result.scalar_one_or_none()

        if not existing:
            # Роли нет — создаём
            role = Role(name=role_name, description=role_desc)
            db.add(role)
            logger.info(f"Создана роль: {role_name}")

    # flush() — отправляем SQL в БД, но НЕ коммитим.(чтобы роли получили id, но без коммита)
    await db.flush()

    # ═══════════════════════════════════════════════════════════
    # ШАГ 2. Достаём роли (теперь они точно существуют)
    # ═══════════════════════════════════════════════════════════
    admin_role = (await db.execute(select(Role).where(Role.name == ADMIN_ROLE_NAME))).scalar_one_or_none()
    user_role = (await db.execute(select(Role).where(Role.name == "user"))).scalar_one_or_none()

    # ═══════════════════════════════════════════════════════════
    # ШАГ 3. Стандартные группы (роль привязываем к группе)
    # ═══════════════════════════════════════════════════════════════
    default_groups = {
        ADMIN_GROUP_NAME: ("Администраторы системы", admin_role),
        "users": ("Пользователи системы", user_role),
    }

    for group_name, (group_desc, role) in default_groups.items():
        result = await db.execute(select(Group).where(Group.name == group_name))
        existing = result.scalar_one_or_none()

        if not existing:
            group = Group(name=group_name, description=group_desc, is_builtin=True)
            if role:
                group.roles.append(role)
            db.add(group)
            logger.info(f"Создана группа: {group_name}")

    # flush() — чтобы группы получили id до шага с администратором
    await db.flush()

    # ═══════════════════════════════════════════════════════════════
    # ШАГ 4. Администратор
    # ═══════════════════════════════════════════════════════════
    # Загружаем admin с группами и их ролями (цепочка selectinload)
    result = await db.execute(
        select(User)
        .where(User.username == BUILTIN_ADMIN_USERNAME)
        .options(selectinload(User.groups).selectinload(Group.roles))
    )
    admin = result.scalar_one_or_none()

    admins_group = (await db.execute(select(Group).where(Group.name == ADMIN_GROUP_NAME))).scalar_one_or_none()


    if not admin:
        # Админа нет — создаём
        admin = User(
            username=BUILTIN_ADMIN_USERNAME,
            email="admin@localhost",
            full_name="Администратор",
            auth_method="local",
            is_active=True,
        )
        admin.set_password("admin")          # пароль: admin

        if admins_group:
            admin.groups.append(admins_group)

        db.add(admin)
        logger.info("Создан администратор (admin / admin)")
    else:
        # Админ есть — проверяем, что он в группе admins (по роли admin)
        if admins_group and not admin.has_role(ADMIN_ROLE_NAME):
            admin.groups.append(admins_group)
            logger.info("Группа '%s' добавлена существующему администратору", ADMIN_GROUP_NAME)

    # ═══════════════════════════════════════════════════════════
    # ШАГ 5. Сохраняем всё
    # ═══════════════════════════════════════════════════════════
    await db.commit()
    logger.info("Seed-данные применены")