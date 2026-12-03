# ═══════════════════════════════════════════════════════════════
# auth/routers/roles.py
# ═══════════════════════════════════════════════════════════════
"""
Роуты управления ролями (только для админов).

Полный CRUD:
- GET    /auth/admin/roles        — список ролей
- POST   /auth/admin/roles        — создать роль
- GET    /auth/admin/roles/{id}   — получить роль
- PATCH  /auth/admin/roles/{id}   — обновить роль (частично)
- DELETE /auth/admin/roles/{id}   — удалить роль
"""

from fastapi import APIRouter, Depends, status, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ..deps import get_db
from ..models import User, Role
from ..schemas import RoleCreate, RoleRead, RoleUpdate, Page, RolePermissions
from ..security import admin_required
from ..services import role_service
from ..exceptions import RoleNotFound

# APIRouter — набор маршрутов (аналог Flask Blueprint)
# prefix="/admin/roles" — все URL начинаются с /auth/admin/roles
# (потому что главный router в AuthModule имеет prefix="/auth")
# tags=["admin-roles"] — группировка в Swagger
router = APIRouter(prefix="/admin/rest/roles", tags=["admin-roles"])


# ═══════════════════════════════════════════════════════════════
# СПИСОК ВСЕХ РОЛЕЙ (с пагинацией)
# ═══════════════════════════════════════════════════════════════
@router.get("", response_model=Page[RoleRead])
async def list_roles(
    db: AsyncSession = Depends(get_db),
    page: int = Query(1, ge=1, description="Номер страницы (с 1)"),
    limit: int = Query(20, ge=1, le=100, description="Размер страницы (1–100)"),
    sort_by: str = Query("id", description="Поле сортировки"),
    sort_order: str = Query("asc", description="Направление сортировки: asc | desc"),
    _admin: User = Depends(admin_required)):
    """
    Получить список всех ролей с пагинацией.
    """
    items, total = await role_service.get_all_roles(
        db, 
        page=page, 
        limit=limit,
        sort_by=sort_by,
        sort_order=sort_order,
        )

    pages = (total + limit - 1) // limit

    return Page(items=items, total=total, page=page, limit=limit, pages=pages)


# ═══════════════════════════════════════════════════════════════
# СОЗДАНИЕ РОЛИ
# ═══════════════════════════════════════════════════════════════
@router.post("", response_model=RoleRead, status_code=status.HTTP_201_CREATED)
async def create_role(data: RoleCreate, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """
    Создать новую роль (имя + описание + права в одном запросе).
    """
    # Права вытаскиваем отдельно — create_role их не принимает
    permissions = data.permissions
    payload = data.model_dump(exclude={"permissions"})

    role = await role_service.create_role(db, **payload)

    # Если передали права — выдаём их роли
    if permissions:
        await role_service.set_permissions(db, role, permissions)

    return role


# ═══════════════════════════════════════════════════════════════
# ПОЛУЧЕНИЕ ОДНОЙ РОЛИ ПО ID
# ═══════════════════════════════════════════════════════════════
@router.get("/{role_id}", response_model=RoleRead)
async def get_role(role_id: int, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """
    Получить роль по ID.

    role_id: int — FastAPI сам достанет {role_id} из URL и
    преобразует в число. Если в URL будет не число (например "/abc"),
    FastAPI вернёт 422 автоматически.
    """
    role = await role_service.get_role_by_id(db, role_id)
    if not role:
        raise RoleNotFound(role_id)
    return role


# ═══════════════════════════════════════════════════════════════
# ОБНОВЛЕНИЕ РОЛИ (частичное)
# ═══════════════════════════════════════════════════════════════
@router.patch("/{role_id}", response_model=RoleRead)
async def update_role(role_id: int, data: RoleUpdate, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """
    Частично обновить роль.

    PATCH (не PUT) — потому что обновление ЧАСТИЧНОЕ:
    клиент может прислать только description, не трогая name.

    exclude_unset=True — в словарь попадут только те поля,
    которые клиент реально передал (остальные пропустим).
    """
    role = await role_service.get_role_by_id(db, role_id)
    if not role:
        raise RoleNotFound(role_id)

    # Права — отдельно (update_role их не принимает)
    permissions = data.permissions
    payload = data.model_dump(exclude_unset=True, exclude={"permissions"})

    role = await role_service.update_role(db, role, **payload)

    # Если права переданы — заменяем их
    if permissions is not None:
        await role_service.set_permissions(db, role, permissions)

    return role

# ═══════════════════════════════════════════════════════════════
# УДАЛЕНИЕ РОЛИ
# ═══════════════════════════════════════════════════════════════
@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_role(role_id: int, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required)):
    """
    Удалить роль.

    status_code=204 — "No Content": успешное удаление, тело ответа пустое.
    Функция возвращает None — FastAPI отдаст пустой ответ с кодом 204.
    """
    role = await role_service.get_role_by_id(db, role_id)
    if not role:
        raise RoleNotFound(role_id)

    await role_service.delete_role(db, role)
    return None   # 204 No Content — тела нет


# ═══════════════════════════════════════════════════════════════
# ПРАВА РОЛИ (чекбоксы)
# ═══════════════════════════════════════════════════════════════
@router.get("/{role_id}/permissions", response_model=RolePermissions)
async def get_role_permissions(role_id: int, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required),):
    """
    Получить список прав роли.

    Право — строка вида "namespace.resource.action" (например "auth.users.view").
    Одна строка покрывает все эндпоинты этого действия.
    """
    role = await role_service.get_role_by_id(db, role_id)
    if not role:
        raise RoleNotFound(role_id)

    return RolePermissions(permissions=role.permissions or [])


@router.put("/{role_id}/permissions", response_model=RolePermissions)
async def update_role_permissions(role_id: int, data: RolePermissions, db: AsyncSession = Depends(get_db), _admin: User = Depends(admin_required),):
    """
    Сохранить права роли (список чекбоксов).

    Принимает полный список прав (заменяет предыдущий целиком).
    Тело: {"permissions": ["auth.users.view", "auth.users.create"]}
    """
    role = await role_service.get_role_by_id(db, role_id)
    if not role:
        raise RoleNotFound(role_id)

    await role_service.set_permissions(db, role, data.permissions)

    return RolePermissions(permissions=role.permissions)
