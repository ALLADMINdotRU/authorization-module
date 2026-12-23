# ═══════════════════════════════════════════════════════════════
# auth/routers/roles.py
# ═══════════════════════════════════════════════════════════════
"""
Роуты управления ролями (доступ по правам auth.roles.*).

Полный CRUD + права роли + пользователи роли:
- GET    /auth/admin/rest/roles              — список ролей
- POST   /auth/admin/rest/roles              — создать роль
- GET    /auth/admin/rest/roles/{id}         — получить роль
- PATCH  /auth/admin/rest/roles/{id}         — обновить роль (частично)
- DELETE /auth/admin/rest/roles/{id}         — удалить роль
- GET/PUT /auth/admin/rest/roles/{id}/permissions — права роли
- GET/PUT /auth/admin/rest/roles/{id}/users  — пользователи роли
"""

from fastapi import APIRouter, Depends, status, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ..deps import get_db
from ..models import Role
from ..schemas import (
    RoleCreate, RoleRead, RoleUpdate, Page, RolePermissions,
    RoleUsersUpdate, RoleUsersRead,
)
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
    sort_order: str = Query("asc", description="Направление сортировки: asc | desc")):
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
async def create_role(data: RoleCreate, db: AsyncSession = Depends(get_db)):
    """
    Создать новую роль (имя + описание + права в одном запросе).
    """
    # Права вытаскиваем отдельно — create_role их не принимает
    permissions = data.permissions
    payload = data.model_dump(exclude={"permissions"})

    # Права проверяем ДО создания роли: иначе роль успеет создаться,
    # а запрос потом упадёт с 400 на неизвестных правах
    if permissions:
        await role_service.validate_permissions(db, permissions)

    role = await role_service.create_role(db, **payload)

    # Если передали права — выдаём их роли
    if permissions:
        await role_service.set_permissions(db, role, permissions)

    return role


# ═══════════════════════════════════════════════════════════════
# ПОЛУЧЕНИЕ ОДНОЙ РОЛИ ПО ID
# ═══════════════════════════════════════════════════════════════
@router.get("/{role_id}", response_model=RoleRead)
async def get_role(role_id: int, db: AsyncSession = Depends(get_db)):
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
async def update_role(role_id: int, data: RoleUpdate, db: AsyncSession = Depends(get_db)):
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

    # Права проверяем ДО обновления роли: иначе имя/описание успеет
    # сохраниться, а запрос потом упадёт с 400 на неизвестных правах
    if permissions is not None:
        await role_service.validate_permissions(db, permissions)

    role = await role_service.update_role(db, role, **payload)

    # Если права переданы — заменяем их
    if permissions is not None:
        await role_service.set_permissions(db, role, permissions)

    return role

# ═══════════════════════════════════════════════════════════════
# УДАЛЕНИЕ РОЛИ
# ═══════════════════════════════════════════════════════════════
@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_role(role_id: int, db: AsyncSession = Depends(get_db)):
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
async def get_role_permissions(role_id: int, db: AsyncSession = Depends(get_db)):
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
async def update_role_permissions(role_id: int, data: RolePermissions, db: AsyncSession = Depends(get_db)):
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


# ═══════════════════════════════════════════════════════════════
# ПОЛЬЗОВАТЕЛИ РОЛИ (обратная сторона user_roles)
# ═══════════════════════════════════════════════════════════════
@router.get("/{role_id}/users", response_model=RoleUsersRead)
async def get_role_users(role_id: int, db: AsyncSession = Depends(get_db)):
    """
    Получить список пользователей роли.

    Args:
        role_id: id роли
        db: асинхронная сессия БД

    Raises:
        RoleNotFound: если роль не найдена
    """
    role = await role_service.get_role_by_id(db, role_id)
    if not role:
        raise RoleNotFound(role_id)
    return RoleUsersRead(users=role.users)


@router.put("/{role_id}/users", response_model=RoleUsersRead)
async def assign_role_users(role_id: int, data: RoleUsersUpdate, db: AsyncSession = Depends(get_db)):
    """
    Назначить пользователей роли (полная замена состава этой роли).

    Меняется только членство в этой роли; другие роли пользователей не
    затрагиваются. Для роли admin должен остаться хотя бы один активный
    администратор (400 cannot_remove_last_admin).

    Тело: {"user_ids": [1, 3]}
    """
    role = await role_service.get_role_by_id(db, role_id)
    if not role:
        raise RoleNotFound(role_id)

    role = await role_service.set_role_users(db, role, data.user_ids)
    return RoleUsersRead(users=role.users)
