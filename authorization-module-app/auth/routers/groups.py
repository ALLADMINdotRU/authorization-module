# ═══════════════════════════════════════════════════════════════
# auth/routers/groups.py
# ═══════════════════════════════════════════════════════════════
"""
Роуты управления группами (только для админов).

Полный CRUD + назначение ролей и участников:
- GET    /auth/admin/rest/groups           — список групп
- POST   /auth/admin/rest/groups           — создать группу
- GET    /auth/admin/rest/groups/{id}      — получить группу
- PATCH  /auth/admin/rest/groups/{id}      — обновить группу (частично)
- DELETE /auth/admin/rest/groups/{id}      — удалить группу
- GET/PUT /auth/admin/rest/groups/{id}/roles   — роли группы
- GET/PUT /auth/admin/rest/groups/{id}/users   — участники группы
"""

from fastapi import APIRouter, Depends, status, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ..deps import get_db
from ..models import User
from ..schemas import (
    GroupCreate, GroupRead, GroupUpdate, Page,
    GroupRolesRead, GroupRolesUpdate,
    GroupUsersRead, GroupUsersUpdate,
)
from ..security import admin_required
from ..services import group_service
from ..exceptions import GroupNotFound

router = APIRouter(prefix="/admin/rest/groups", tags=["admin-groups"])


# ═══════════════════════════════════════════════════════════════
# СПИСОК ГРУПП (с пагинацией)
# ═══════════════════════════════════════════════════════════════
@router.get("", response_model=Page[GroupRead])
async def list_groups(
    db: AsyncSession = Depends(get_db),
    page: int = Query(1, ge=1, description="Номер страницы (с 1)"),
    limit: int = Query(20, ge=1, le=100, description="Размер страницы (1–100)"),
    sort_by: str = Query("id", description="Поле сортировки"),
    sort_order: str = Query("asc", description="Направление сортировки: asc | desc"),
    _admin: User = Depends(admin_required),
):
    """Список групп с пагинацией."""
    items, total = await group_service.get_all_groups(
        db, page=page, limit=limit, sort_by=sort_by, sort_order=sort_order,
    )
    pages = (total + limit - 1) // limit
    return Page(items=items, total=total, page=page, limit=limit, pages=pages)


# ═══════════════════════════════════════════════════════════════
# СОЗДАНИЕ ГРУППЫ
# ═══════════════════════════════════════════════════════════════
@router.post("", response_model=GroupRead, status_code=status.HTTP_201_CREATED)
async def create_group(data: GroupCreate, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """Создать группу (имя + описание)."""
    return await group_service.create_group(db, **data.model_dump())


# ═══════════════════════════════════════════════════════════════
# ПОЛУЧЕНИЕ ОДНОЙ ГРУППЫ ПО ID
# ═══════════════════════════════════════════════════════════════
@router.get("/{group_id}", response_model=GroupRead)
async def get_group(group_id: int, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """Получить группу по ID."""
    group = await group_service.get_group_by_id(db, group_id)
    if not group:
        raise GroupNotFound(group_id)
    return group


# ═══════════════════════════════════════════════════════════════
# ОБНОВЛЕНИЕ ГРУППЫ (частичное)
# ═══════════════════════════════════════════════════════════════
@router.patch("/{group_id}", response_model=GroupRead)
async def update_group(group_id: int, data: GroupUpdate, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """Обновить группу (частично, только переданные поля)."""
    group = await group_service.get_group_by_id(db, group_id)
    if not group:
        raise GroupNotFound(group_id)
    return await group_service.update_group(db, group, **data.model_dump(exclude_unset=True))


# ═══════════════════════════════════════════════════════════════
# УДАЛЕНИЕ ГРУППЫ
# ═══════════════════════════════════════════════════════════════
@router.delete("/{group_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_group(group_id: int, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """Удалить группу (участники не удаляются, а «выпадают» из неё)."""
    group = await group_service.get_group_by_id(db, group_id)
    if not group:
        raise GroupNotFound(group_id)
    await group_service.delete_group(db, group)
    return None   # 204 No Content — тела нет


# ═══════════════════════════════════════════════════════════════
# РОЛИ ГРУППЫ (назначение ролей)
# ═══════════════════════════════════════════════════════════════
@router.get("/{group_id}/roles", response_model=GroupRolesRead)
async def get_group_roles(group_id: int, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """Получить список ролей группы."""
    group = await group_service.get_group_by_id(db, group_id)
    if not group:
        raise GroupNotFound(group_id)
    return GroupRolesRead(roles=group.roles)


@router.put("/{group_id}/roles", response_model=GroupRolesRead)
async def assign_group_roles(group_id: int, data: GroupRolesUpdate, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """Назначить роли группе (полная замена списка)."""
    group = await group_service.get_group_by_id(db, group_id)
    if not group:
        raise GroupNotFound(group_id)
    group = await group_service.set_group_roles(db, group, data.role_ids)
    return GroupRolesRead(roles=group.roles)


# ═══════════════════════════════════════════════════════════════
# УЧАСТНИКИ ГРУППЫ (назначение пользователей)
# ═══════════════════════════════════════════════════════════════
@router.get("/{group_id}/users", response_model=GroupUsersRead)
async def get_group_users(group_id: int, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """Получить список участников группы."""
    group = await group_service.get_group_by_id(db, group_id)
    if not group:
        raise GroupNotFound(group_id)
    return GroupUsersRead(users=group.users)


@router.put("/{group_id}/users", response_model=GroupUsersRead)
async def assign_group_users(group_id: int, data: GroupUsersUpdate, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """Назначить участников группе (полная замена списка)."""
    group = await group_service.get_group_by_id(db, group_id)
    if not group:
        raise GroupNotFound(group_id)
    group = await group_service.set_group_users(db, group, data.user_ids)
    return GroupUsersRead(users=group.users)