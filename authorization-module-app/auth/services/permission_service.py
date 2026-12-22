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


async def get_known_permission_names(db: AsyncSession) -> set[str]:
    """
    Получить множество ВСЕХ существующих имён прав из каталога.

    Имя права = "namespace.resource.action" (например "auth.users.view").
    Одно имя может встречаться у нескольких эндпоинтов — возвращаем
    уникальные имена (их и хранит Role.permissions).

    Args:
        db: сессия БД

    Returns:
        set[str] — например {"auth.users.view", "auth.users.edit", ...}
    """
    result = await db.execute(
        select(Permission.namespace, Permission.resource, Permission.action).distinct()
    )
    return {f"{namespace}.{resource}.{action}" for namespace, resource, action in result.all()}
