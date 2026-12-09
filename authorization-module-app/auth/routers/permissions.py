# ═══════════════════════════════════════════════════════════════
# auth/routers/permissions.py
# ═══════════════════════════════════════════════════════════════
"""
Роуты управления правами доступа (только для админов).

Список эндпоинтов
"""
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from ..deps import get_db
from ..models import User
from ..schemas import PermissionRead
from ..security import admin_required
from ..services import permission_service

router = APIRouter(prefix="/admin/rest/permissions", tags=["admin-permissions"])


@router.get("", response_model=list[PermissionRead])
async def list_permissions(
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(admin_required),
):
    """Список всех эндпоинтов с флагом защиты."""
    return await permission_service.get_all_permissions(db)