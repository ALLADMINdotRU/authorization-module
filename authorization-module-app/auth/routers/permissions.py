# ═══════════════════════════════════════════════════════════════
# auth/routers/permissions.py
# ═══════════════════════════════════════════════════════════════
"""
Роуты управления правами доступа (только для админов).

Список эндпоинтов + переключение защиты (protected).
"""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from ..deps import get_db
from ..models import User
from ..schemas import PermissionRead, PermissionUpdate
from ..security import admin_required
from ..services import permission_service
from ..exceptions import PermissionNotFound

router = APIRouter(prefix="/admin/rest/permissions", tags=["admin-permissions"])


@router.get("", response_model=list[PermissionRead])
async def list_permissions(
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(admin_required),
):
    """Список всех эндпоинтов с флагом защиты."""
    return await permission_service.get_all_permissions(db)


@router.patch("/{permission_id}", response_model=PermissionRead)
async def update_permission(
    permission_id: int,
    data: PermissionUpdate,
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(admin_required),
):
    """Переключить защиту эндпоинта (protected=true/false)."""
    permission = await permission_service.get_permission_by_id(db, permission_id)
    if not permission:
        raise PermissionNotFound(permission_id)

    return await permission_service.set_protected(db, permission, data.protected)