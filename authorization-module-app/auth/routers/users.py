# ═══════════════════════════════════════════════════════════════
# auth/routers/users.py
# ═══════════════════════════════════════════════════════════════
"""
Роуты управления пользователями.

Доступ: права вида auth.users.* (admin проходит всегда).
"""

from fastapi import APIRouter, Depends, status, Query, UploadFile, File
from sqlalchemy.ext.asyncio import AsyncSession

from ..deps import get_db
from ..models import User
from ..schemas import (
    UserCreate, UserRead, UserAdminRead, UserUpdate, Page, PhotoRead,
    UserGroupsUpdate, UserGroupsRead,
    UserRolesUpdate, UserRolesRead,
)
from ..security import get_current_active_user
from ..services import user_service, photo_service
from ..exceptions import UserNotFound, UserNotDeleted, InvalidPhoto


router = APIRouter(prefix="/admin/rest/users", tags=["admin-users"])


# ═══════════════════════════════════════════════════════════════
# СПИСОК ПОЛЬЗОВАТЕЛЕЙ (с пагинацией)
# ═══════════════════════════════════════════════════════════════
@router.get("", response_model=Page[UserAdminRead])
async def list_users(
    include_deleted: bool = Query(True, description="Показывать удалённых пользователей"),
    page: int = Query(1, ge=1, description="Номер страницы (с 1)"),
    limit: int = Query(20, ge=1, le=100, description="Размер страницы (1–100)"),
    sort_by: str = Query("id", description="Поле сортировки"),
    sort_order: str = Query("asc", description="Направление сортировки: asc | desc"),
    db: AsyncSession = Depends(get_db),
    ):
    """
    Список пользователей с пагинацией.

    Возвращает НЕ голый список, а структуру:
        { items, total, page, limit, pages }

    Примеры:
        ?page=1&limit=20          → 1-я страница по 20
        ?include_deleted=true     → включая удалённых
        ?sort_by=id&sort_order=desc     → сортировка по ID по убыванию
    """

    # Сервис возвращает (элементы страницы, общее количество)
    items, total = await user_service.get_all_users(
        db,
        include_deleted=include_deleted,
        page=page,
        limit=limit,
        sort_by=sort_by,
        sort_order=sort_order,
    )

    # pages — сколько всего страниц = total / limit с округлением ВВЕРХ.
    # (total + limit - 1) // limit — целочисленный ceil.
    # Пример: total=153, limit=20 → (153+19)//20 = 8 страниц.
    pages = (total + limit - 1) // limit


    return Page(
        items=items,
        total=total,
        page=page,
        limit=limit,
        pages=pages,
    )


@router.post("", response_model=UserAdminRead, status_code=status.HTTP_201_CREATED)
async def create_user(data: UserCreate, db: AsyncSession = Depends(get_db)):
    """
    Создать пользователя.

    По умолчанию пользователь всегда попадает в группу "users" и получает
    роль "user". В теле можно передать group_ids (доп. группы) и role_ids
    (доп. роли). Response — UserAdminRead (с полями groups и roles).
    """
    return await user_service.create_user(db, **data.model_dump())


@router.get("/{user_id}", response_model=UserAdminRead)
async def get_user(user_id: int, db: AsyncSession = Depends(get_db)):
    """Получить пользователя по ID."""
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)
    return user


@router.patch("/{user_id}", response_model=UserRead)
async def update_user(user_id: int, data: UserUpdate, db: AsyncSession = Depends(get_db)):
    """
    Обновить пользователя (частично) + при необходимости его группы и роли.

    group_ids / role_ids передаются отдельными полями:
    - поле отсутствует → не трогаем;
    - [] → очистить;
    - [1, 3] → заменить на указанные.
    """
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)

    # Разделяем: group_ids и role_ids — отдельно, остальное — поля профиля
    payload = data.model_dump(exclude_unset=True)
    group_ids = payload.pop("group_ids", None)
    role_ids = payload.pop("role_ids", None)

    # Группы присланы явно (даже пустым списком) → заменяем
    if group_ids is not None:
        user = await user_service.set_user_groups(db, user, group_ids)

    # Роли присланы явно → заменяем (с защитой последнего админа)
    if role_ids is not None:
        user = await user_service.set_user_roles(db, user, role_ids)

    # Остальные поля профиля — если есть что обновлять
    if payload:
        user = await user_service.update_user(db, user, **payload)

    return user


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user(user_id: int, db: AsyncSession = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    """
    Мягкое удаление пользователя.

    Запреты (400):
    - cannot_delete_self — нельзя удалить себя;
    - cannot_delete_builtin_admin — нельзя удалить встроенного 'admin';
    - cannot_delete_last_admin — нельзя удалить последнего активного админа.
    """
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)
    await user_service.delete_user(db, user, current_user.id)
    return None  # 204 No Content — нет тела ответа


# ═══════════════════════════════════════════════════════════════
# Восстановить удалённого пользователя.
# ═══════════════════════════════════════════════════════════════
@router.post("/{user_id}/restore", response_model=UserAdminRead)
async def restore_user(user_id: int, db: AsyncSession = Depends(get_db)):
    """
    Только для админов. Возвращает восстановленного пользователя.
    """
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)

    # Защита: нельзя «восстановить» пользователя, который не был удалён.
    # Иначе restore() сбросил бы is_active и случайно разблокировал активного.
    if not user.is_deleted:
        raise UserNotDeleted(user_id)

    await user_service.restore_user(db, user)
    # Перечитываем через get_user_by_id, чтобы вернуть пользователя с загруженными группами
    # (restore_user внутри делает db.refresh, который «сбрасывает» relationship-связи).
    return await user_service.get_user_by_id(db, user_id)


# ═══════════════════════════════════════════════════════════════
# ФОТОГРАФИЯ ПОЛЬЗОВАТЕЛЯ (загрузка и удаление — только админ)
# ═══════════════════════════════════════════════════════════════
@router.post("/{user_id}/photo", response_model=PhotoRead)
async def upload_photo(
    user_id: int,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    """
    Загрузить фото пользователя (multipart/form-data, поле file).

    Принимает обрезанный фронтом квадрат, сохраняет в двух размерах:
    avatar (96×96) и profile (512×512), обе в WebP.
    """
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)

    raw = await file.read()                       # читаем байты файла
    try:
        await photo_service.save_photo(db, user, raw)
    except ValueError as e:
        raise InvalidPhoto(str(e))                # файл не картинка / слишком большой

    return PhotoRead(has_photo=True, url=f"/auth/users/{user_id}/photo?size=avatar")


@router.delete("/{user_id}/photo", status_code=status.HTTP_204_NO_CONTENT)
async def delete_photo(
    user_id: int,
    db: AsyncSession = Depends(get_db),
):
    """Удалить фото пользователя."""
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)

    await photo_service.delete_photo(db, user)
    return None   # 204 No Content


# ═══════════════════════════════════════════════════════════════
# ГРУППЫ ПОЛЬЗОВАТЕЛЯ (назначение групп)
# ═══════════════════════════════════════════════════════════════
@router.get("/{user_id}/groups", response_model=UserGroupsRead)
async def get_user_groups(
    user_id: int,
    db: AsyncSession = Depends(get_db),
):
    """
    Получить список групп пользователя.

    Args:
        user_id: id пользователя, чьи группы смотрим
        db: асинхронная сессия БД

    Returns:
        UserGroupsRead — список групп пользователя
    """
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)
    return UserGroupsRead(groups=user.groups)


@router.put("/{user_id}/groups", response_model=UserGroupsRead)
async def assign_groups(
    user_id: int,
    data: UserGroupsUpdate,
    db: AsyncSession = Depends(get_db),
):
    """
    Назначить группы пользователю (полная замена набора).

    Принимает итоговый список id групп и делает его текущим набором
    групп пользователя: старые группы сбрасываются, назначаются переданные.

    Args:
        user_id: id пользователя, которому назначаем группы
        data: тело запроса с полем group_ids (например {"group_ids": [1, 3]})
        db: асинхронная сессия БД

    Raises:
        UserNotFound: если пользователь не найден
        GroupNotFound: если какой-то group_id не существует (из сервиса)

    Returns:
        UserGroupsRead — обновлённый список групп пользователя
    """
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)

    user = await user_service.set_user_groups(db, user, data.group_ids)
    return UserGroupsRead(groups=user.groups)


# ═══════════════════════════════════════════════════════════════
# РОЛИ ПОЛЬЗОВАТЕЛЯ (назначение ролей)
# ═══════════════════════════════════════════════════════════════
@router.get("/{user_id}/roles", response_model=UserRolesRead)
async def get_user_roles(
    user_id: int,
    db: AsyncSession = Depends(get_db),
):
    """
    Получить роли пользователя.

    Args:
        user_id: id пользователя, чьи роли смотрим
        db: асинхронная сессия БД

    Raises:
        UserNotFound: если пользователь не найден
    """
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)
    return UserRolesRead(roles=user.roles)


@router.put("/{user_id}/roles", response_model=UserRolesRead)
async def assign_user_roles(
    user_id: int,
    data: UserRolesUpdate,
    db: AsyncSession = Depends(get_db),
):
    """
    Назначить роли пользователю (полная замена набора).

    Принимает итоговый список id ролей и делает его текущим набором ролей
    пользователя. Защита: нельзя снять роль admin с последнего активного
    администратора (400 cannot_remove_last_admin).

    Args:
        user_id: id пользователя, которому назначаем роли
        data: тело запроса с полем role_ids (например {"role_ids": [1, 3]})
        db: асинхронная сессия БД

    Raises:
        UserNotFound: если пользователь не найден
        RoleNotFound: если какой-то role_id не существует
        CannotRemoveLastAdmin: попытка снять роль admin с последнего админа
    """
    user = await user_service.get_user_by_id(db, user_id)
    if not user:
        raise UserNotFound(user_id)

    user = await user_service.set_user_roles(db, user, data.role_ids)
    return UserRolesRead(roles=user.roles)