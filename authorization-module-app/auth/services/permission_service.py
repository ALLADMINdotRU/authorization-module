# ═══════════════════════════════════════════════════════════════
# auth/services/permission_service.py
# ═══════════════════════════════════════════════════════════════
"""
Сервис прав доступа (CRUD над таблицей permissions).
"""
import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import Permission
from ..exceptions import PermissionBuiltin

logger = logging.getLogger(__name__)


async def get_all_permissions(db: AsyncSession) -> list[Permission]:
    """
    Получить все эндпоинты (отсортированы по resource + action).

    Args:
        db: сессия БД

    Returns:
        list[Permission]
    """
    result = await db.execute(select(Permission).order_by(Permission.resource, Permission.action))

    return list(result.scalars().all())


async def get_permission_by_id(db: AsyncSession, permission_id: int) -> Permission | None:
    """Найти эндпоинт по ID (или None)."""
    return await db.get(Permission, permission_id)


async def set_protected(db: AsyncSession, permission: Permission, protected: bool) -> Permission:
    """
    Переключить защиту эндпоинта.

    Args:
        db: сессия БД
        permission: эндпоинт
        protected: True = защищать, False = открыть

    Raises:
        PermissionBuiltin: если эндпоинт системный (нельзя менять)
    """
    if permission.is_builtin:
        raise PermissionBuiltin()

    permission.set_protected(protected)   # модель меняет поле
    await db.commit()
    await db.refresh(permission)

    logger.info("Защита эндпоинта '%s' → %s", permission.name, protected)
    return permission