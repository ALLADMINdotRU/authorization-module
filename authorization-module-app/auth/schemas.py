# ═══════════════════════════════════════════════════════════════
# auth/schemas.py
# ═══════════════════════════════════════════════════════════════
"""
Pydantic-схемы (аналог WTForms во Flask).

Зачем нужны отдельные схемы для создания/чтения/обновления:
- Create: что принимаем при создании (пароль нужен)
- Read:   что возвращаем клиенту (пароль НИКОГДА не возвращаем!)
- Update: что принимаем при обновлении (поля опциональны)
"""

from datetime import datetime
from typing import Generic, TypeVar
from pydantic import BaseModel, ConfigDict, EmailStr, Field


# T — «любой тип». Page[User] = страница пользователей, Page[Role] = страница ролей.
T = TypeVar("T")

class Page(BaseModel, Generic[T]):
    """Универсальная схема пагинации для любого списка."""
    items: list[T]    # элементы текущей страницы
    total: int        # сколько всего записей
    page: int         # текущая страница
    limit: int        # размер страницы
    pages: int        # сколько всего страниц


# ═══════════════════════════════════════════════════════════════
# БАЗОВАЯ НАСТРОЙКА (общая для всех схем)
# ═══════════════════════════════════════════════════════════════
# ConfigDict(from_attributes=True) — разрешает Pydantic читать
# данные из SQLAlchemy-моделей напрямую (obj.username, obj.email).
# Это нужно, чтобы превращать объект User из БД в JSON-ответ.
class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)



# ═══════════════════════════════════════════════════════════════
# СХЕМЫ РОЛИ
# ═══════════════════════════════════════════════════════════════

class RoleCreate(ORMModel):
    """Что принимаем при создании роли (имя + описание + права)."""
    name: str
    description: str | None = None
    permissions: list[str] = []   # права при создании (опционально, по умолчанию пусто)


class RoleRead(ORMModel):
    """Что возвращаем клиенту."""
    id: int
    name: str
    description: str | None = None
    permissions: list[str] = []   # права роли


class RoleUpdate(ORMModel):
    """Что принимаем при обновлении роли (всё опционально)."""
    name: str | None = None
    description: str | None = None
    permissions: list[str] | None = None   # если передан — заменить права целиком


# ═══════════════════════════════════════════════════════════════
# СХЕМЫ ГРУППЫ
# ═══════════════════════════════════════════════════════════════

class GroupCreate(ORMModel):
    """Что принимаем при создании группы (имя + описание)."""
    name: str
    description: str | None = None


class GroupRead(ORMModel):
    """Что возвращаем клиенту."""
    id: int
    name: str
    description: str | None = None
    is_builtin: bool


class GroupUpdate(ORMModel):
    """Что принимаем при обновлении группы (всё опционально)."""
    name: str | None = None
    description: str | None = None



class PhotoRead(ORMModel):
    """Информация о фото пользователя (ответ при загрузке)."""
    has_photo: bool            # есть ли теперь фото (True/False)
    url: str | None = None     # ссылка на аватар (или None, если фото нет)


# ═══════════════════════════════════════════════════════════════
# СХЕМЫ ПОЛЬЗОВАТЕЛЯ
# ═══════════════════════════════════════════════════════════════

class UserCreate(ORMModel):
    """Что принимаем при создании пользователя."""
    username: str
    password: str | None = None       # для LDAP-пользователей пароль не нужен
    email: EmailStr | None = None     # EmailStr — валидация email
    full_name: str | None = None
    mobile_phone: str | None = None
    ip_phone: str | None = None
    messenger: str | None = None
    company: str | None = None
    department: str | None = None
    position: str | None = None
    auth_method: str = "local"        # 'local' или 'ldap'
    is_active: bool = True
    group_ids: list[int] | None = None   # выбранные группы; базовая "users" добавляется всегда
    role_ids: list[int] | None = None    # выбранные роли; роль "user" добавляется всегда


class UserRead(ORMModel):
    """Что возвращаем клиенту (БЕЗ пароля!)."""
    id: int
    username: str
    email: str | None = None
    full_name: str | None = None
    mobile_phone: str | None = None
    ip_phone: str | None = None
    messenger: str | None = None
    company: str | None = None
    department: str | None = None
    position: str | None = None
    is_active: bool
    auth_method: str
    created_at: datetime
    photo_updated_at: datetime | None = None   # время последней загрузки фото (None = фото нет)

class UserAdminRead(UserRead):
    """
    Расширенная схема для админки: включает поля мягкого удаления и группы.
    Наследует все поля UserRead и добавляет служебные.
    """
    is_deleted: bool
    deleted_at: datetime | None = None
    deleted_by: int | None = None
    groups: list[GroupRead] = []   # группы пользователя (грузим сразу, чтобы не делать отдельный запрос)
    roles: list[RoleRead] = []     # роли пользователя (источник прав; тоже грузим сразу)


class UserUpdate(ORMModel):
    """Что принимаем при обновлении (все поля опциональны)."""
    username: str | None = None
    password: str | None = None
    email: EmailStr | None = None
    full_name: str | None = None
    mobile_phone: str | None = None
    ip_phone: str | None = None
    messenger: str | None = None
    company: str | None = None
    department: str | None = None
    position: str | None = None
    auth_method: str | None = None
    is_active: bool | None = None
    group_ids: list[int] | None = None   # None = не трогать группы, [] = очистить, [1,3] = заменить
    role_ids: list[int] | None = None    # None = не трогать роли, [] = очистить, [1,3] = заменить

# ═══════════════════════════════════════════════════════════════
# СХЕМЫ УЧАСТНИКОВ ГРУППЫ (назначение пользователей группе)
# ═══════════════════════════════════════════════════════════════

class GroupUsersUpdate(ORMModel):
    """Что принимаем при назначении участников группе (замена всего списка)."""
    user_ids: list[int]


class GroupUsersRead(ORMModel):
    """Участники группы — что возвращаем."""
    users: list[UserRead]


# ═══════════════════════════════════════════════════════════════
# СХЕМЫ ГРУПП ПОЛЬЗОВАТЕЛЯ (назначение групп пользователю)
# ═══════════════════════════════════════════════════════════════

class UserGroupsUpdate(ORMModel):
    """Что принимаем при назначении групп пользователю (замена всего списка)."""
    group_ids: list[int]


class UserGroupsRead(ORMModel):
    """Группы пользователя — что возвращаем."""
    groups: list[GroupRead]


# ═══════════════════════════════════════════════════════════════
# СХЕМЫ РОЛЕЙ ПОЛЬЗОВАТЕЛЯ (назначение ролей пользователю)
# ═══════════════════════════════════════════════════════════════

class UserRolesUpdate(ORMModel):
    """Что принимаем при назначении ролей пользователю (замена всего списка)."""
    role_ids: list[int]


class UserRolesRead(ORMModel):
    """Роли пользователя — что возвращаем."""
    roles: list[RoleRead]


# ═══════════════════════════════════════════════════════════════
# СХЕМЫ ПОЛЬЗОВАТЕЛЕЙ РОЛИ (назначение пользователей роли)
# ═══════════════════════════════════════════════════════════════

class RoleUsersUpdate(ORMModel):
    """Что принимаем при назначении пользователей роли (замена всего списка)."""
    user_ids: list[int]


class RoleUsersRead(ORMModel):
    """Пользователи роли — что возвращаем."""
    users: list[UserRead]



# ═══════════════════════════════════════════════════════════════
# СХЕМЫ LDAP-СЕРВЕРА
# ═══════════════════════════════════════════════════════════════

class LDAPServerCreate(ORMModel):
    """Что принимаем при создании LDAP-сервера."""
    name: str
    host: str
    port: int = Field(default=389, ge=1, le=65535)
    domain: str | None = None
    base_dn: str | None = None
    use_ssl: bool = False
    bind_username: str | None = None
    bind_password: str | None = None   # пароль ПРИНИМАЕМ, но не возвращаем
    search_filter: str = "(objectClass=person)"
    is_active: bool = True
    priority: int = 1
    auto_login_enabled: bool = True


class LDAPServerRead(ORMModel):
    """Что возвращаем (БЕЗ пароля)."""
    id: int
    name: str
    host: str
    port: int
    domain: str | None = None
    base_dn: str | None = None
    use_ssl: bool
    bind_username: str | None = None
    search_filter: str
    is_active: bool
    priority: int
    auto_login_enabled: bool
    created_at: datetime
    updated_at: datetime


class LDAPServerUpdate(ORMModel):
    """Что принимаем при обновлении (всё опционально)."""
    name: str | None = None
    host: str | None = None
    port: int | None = Field(default=None, ge=1, le=65535)
    domain: str | None = None
    base_dn: str | None = None
    use_ssl: bool | None = None
    bind_username: str | None = None
    bind_password: str | None = None
    search_filter: str | None = None
    is_active: bool | None = None
    priority: int | None = None
    auto_login_enabled: bool | None = None

# ═══════════════════════════════════════════════════════════════
# СХЕМЫ ПОЛЬЗОВАТЕЛЕЙ ДОМЕНА (LDAP)
# ═══════════════════════════════════════════════════════════════

class LDAPUserRead(ORMModel):
    """Пользователь домена (из LDAP) — что возвращаем в списке."""
    username: str                      # sAMAccountName (короткий логин)
    full_name: str | None = None       # ФИО (cn/displayName)
    email: str | None = None           # почта
    thumbnail: str | None = None       # base64 аватара (thumbnailPhoto)
    in_db: bool                        # уже есть в нашей БД?
    is_active: bool                    # активен (True = вход разрешён)


class LDAPUserImport(ORMModel):
    """Что принимаем при импорте пользователя домена в БД."""
    username: str                      # sAMAccountName — кого импортировать
    is_active: bool = True             # False = добавить и сразу заблокировать



# ═══════════════════════════════════════════════════════════════
# СХЕМЫ АУТЕНТИФИКАЦИИ (JWT) — понадобятся на Этапе 5
# ═══════════════════════════════════════════════════════════════

class Token(BaseModel):
    """Ответ при успешном входе."""
    access_token: str
    token_type: str = "bearer"


class TokenData(BaseModel):
    """Данные, зашитые в JWT-токене."""
    username: str | None = None


# ═══════════════════════════════════════════════════════════════
# СХЕМЫ ПРАВ ДОСТУПА (RBAC)
# ═══════════════════════════════════════════════════════════════

class PermissionRead(ORMModel):
    """Эндпоинт с флагом защиты — что возвращаем."""
    id: int
    namespace: str
    resource: str
    action: str
    method: str
    path: str
    is_builtin: bool
    name: str            # полное имя "auth.users.edit" (property модели)


class RolePermissions(ORMModel):
    """Список прав роли (и при получении, и при сохранении)."""
    permissions: list[str]   # ["auth.users.view", "auth.users.create", ...]


class MeRead(UserRead):
    """Профиль текущего пользователя + его права."""
    permissions: list[str] = []   # ["auth.users.view", "auth.users.create"]
    # Админ имеет все права по умолчанию (аксиома) — его Role.permissions не заполняется,
    # поэтому фронт ориентируется на этот флаг (кнопки/разделы показывать все).
    is_admin: bool = False

