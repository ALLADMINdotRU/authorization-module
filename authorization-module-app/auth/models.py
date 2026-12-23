# ═══════════════════════════════════════════════════════════════
# auth/models.py
# ═══════════════════════════════════════════════════════════════
"""
Модели модуля авторизации: User, Role, Group, LDAPServer, RefreshToken, Permission.

Отличия от Flask-версии:
1. Свой Base (DeclarativeBase) — модуль самодостаточен
2. Синтаксис Mapped[] вместо db.Column()
3. Нет зависимости от Flask-SQLAlchemy
"""

from datetime import datetime, timezone
import bcrypt
import sqlalchemy as sa

# ═══════════════════════════════════════════════════════════════
# helper для чистоты кода
# ═══════════════════════════════════════════════════════════════
def utc_now():
    """Текущее время в UTC (aware, с часовым поясом)."""
    return datetime.now(timezone.utc)

# ═══════════════════════════════════════════════════════════════
# ИМПОРТЫ SQLAlchemy (современный синтаксис 2.0)
# ═══════════════════════════════════════════════════════════════
from sqlalchemy import String, Boolean, Integer, DateTime, Text, ForeignKey, Table, Column, JSON, UniqueConstraint
from sqlalchemy.orm import (
    DeclarativeBase,     # базовый класс для моделей
    Mapped,              # аннотация типа колонки
    mapped_column,       # функция объявления колонки
    relationship,        # связь между таблицами
)

# Шифрование LDAP-паролей (своя утилита модуля)
from .utils.encryption import SimpleEncryptionService

# Константы модуля (имя роли администратора и т.д.)
from .constants import ADMIN_ROLE_NAME

# ═══════════════════════════════════════════════════════════════
# BASE — родитель всех моделей МОДУЛЯ
# ═══════════════════════════════════════════════════════════════
# Почему свой Base, а не корневой:
#   Модуль auth — переносимый. Он не знает, как называется
#   database.py в чужом проекте. Поэтому объявляет СВОЙ Base,
#   и все свои таблицы регистрирует в своём metadata.
#
# Корень на этапе подключения возьмёт Base.metadata модуля
# и создаст таблицы через create_all().
class Base(DeclarativeBase):
    pass


# ═══════════════════════════════════════════════════════════════
# АССОЦИАТИВНАЯ ТАБЛИЦА user_roles (many-to-many: пользователь ↔ роль)
# ═══════════════════════════════════════════════════════════════
# Роли назначаются напрямую пользователю (не группе). Группы — это
# оргструктура (отделы/команды), права они не дают.
user_roles = Table(
    "user_roles",
    Base.metadata,
    Column("user_id", Integer, ForeignKey("users.id"), primary_key=True),
    Column("role_id", Integer, ForeignKey("roles.id"), primary_key=True),
)

# ═══════════════════════════════════════════════════════════════
# АССОЦИАТИВНАЯ ТАБЛИЦА user_groups (many-to-many: пользователь ↔ группа)
# ═══════════════════════════════════════════════════════════════
user_groups = Table(
    "user_groups",
    Base.metadata,
    Column("user_id", Integer, ForeignKey("users.id"), primary_key=True),
    Column("group_id", Integer, ForeignKey("groups.id"), primary_key=True),
)


# ═══════════════════════════════════════════════════════════════
# МОДЕЛЬ: Role
# ═══════════════════════════════════════════════════════════════
class Role(Base):
    """Роль пользователя (admin, user, operator, ...)."""

    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(primary_key=True)                           # Mapped[int] → Integer, primary key
    name: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)  # Mapped[str] → String, НЕ может быть NULL (нет "| None")
    description: Mapped[str | None] = mapped_column(String(200))                # Mapped[str | None] → String, МОЖЕТ быть NULL
    permissions: Mapped[list] = mapped_column(JSON, default=list, server_default=sa.text("'[]'::json"))               # Права роли — список строк "users.view", "users.edit", ...
    users: Mapped[list["User"]] = relationship(                                 # Обратная связь many-to-many (парная к User.roles)
        "User",
        secondary=user_roles,                                                    # через связочную таблицу
        back_populates="roles",
    )

    def set_permissions(self, permissions: list[str]) -> None:
        """Заменяет список прав роли (только меняет поле, НЕ коммитит)."""
        self.permissions = permissions

    def __repr__(self):
        return f"<Role {self.name}>"


# ═══════════════════════════════════════════════════════════════
# МОДЕЛЬ: Group
# ═══════════════════════════════════════════════════════════════
class Group(Base):
    """
    Группа пользователей (оргструктура: отдел, команда, «все пользователи»).

    Права группа не даёт — роли назначаются пользователю напрямую.
    """

    __tablename__ = "groups"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    description: Mapped[str | None] = mapped_column(String(200))
    is_builtin: Mapped[bool] = mapped_column(Boolean, default=False)   # True = системная группа (users, нельзя удалить/переименовать)

    # ── Связь many-to-many с User (состав группы) ──
    users: Mapped[list["User"]] = relationship(
        "User",
        secondary=user_groups,
        back_populates="groups",
    )

    def __repr__(self):
        return f"<Group {self.name}>"


# ═══════════════════════════════════════════════════════════════
# МОДЕЛЬ: User
# ═══════════════════════════════════════════════════════════════
class User(Base):
    """
    Пользователь приложения.

    Может быть:
    - локальный (auth_method='local') — с хешем пароля
    - из LDAP (auth_method='ldap') — без пароля
    """

    __tablename__ = "users"

    # ── Основные поля ──
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    password_hash: Mapped[str | None] = mapped_column(String(200))
    email: Mapped[str | None] = mapped_column(String(120), unique=True)

    # ── Профиль ──
    full_name: Mapped[str | None] = mapped_column(String(200))       # ФИО
    mobile_phone: Mapped[str | None] = mapped_column(String(20))     # мобильный
    ip_phone: Mapped[str | None] = mapped_column(String(20))         # IP-телефон
    messenger: Mapped[str | None] = mapped_column(String(100))       # мессенджер
    company: Mapped[str | None] = mapped_column(String(200))         # организация
    department: Mapped[str | None] = mapped_column(String(200))      # отдел
    position: Mapped[str | None] = mapped_column(String(200))        # должность

    # ── Статус ──
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    auth_method: Mapped[str] = mapped_column(String(20), default="local")  # 'local' | 'ldap'

    # ── Фотография ──
    photo_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))  # None = фото нет

    # ── Мягкое удаление ──
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by: Mapped[int | None] = mapped_column(Integer, ForeignKey("users.id"))

    # ── Связи many-to-many ──
    groups: Mapped[list["Group"]] = relationship(
        "Group",
        secondary=user_groups,                    # через связочную таблицу
        back_populates="users",                  # обратная связь в Group
    )
    roles: Mapped[list["Role"]] = relationship(
        "Role",
        secondary=user_roles,                     # через связочную таблицу
        back_populates="users",                  # обратная связь в Role
    )

    # ── Методы пароля (для local-пользователей) ──
    def set_password(self, password: str):
        """Установить хеш пароля. (bcrypt напрямую)"""
        self.password_hash = bcrypt.hashpw(
            password.encode("utf-8"),
            bcrypt.gensalt(),              # соль генерируется автоматически
        ).decode("utf-8")                  # храним как строку


    def check_password(self, password: str) -> bool:
        """
        Проверить пароль.

        bcrypt.checkpw(password_bytes, hash_bytes) — сравнивает.
        Возвращает True/False.
        """
        if not self.password_hash:
            return False
        return bcrypt.checkpw(
            password.encode("utf-8"),
            self.password_hash.encode("utf-8"),
        )

    # ── Фотография ──
    def clear_photo(self) -> None:
        """Сбросить метку фото (фото удалено или отсутствует на диске)."""
        self.photo_updated_at = None

    def mark_photo_updated(self) -> None:
        """Отметить, что фото обновлено (вызвать при сохранении)."""
        self.photo_updated_at = datetime.now(timezone.utc)

    # ── Методы ролей ──
    def has_role(self, role_name: str) -> bool:
        """Есть ли у пользователя роль role_name (назначена напрямую)?"""
        return any(role.name == role_name for role in self.roles)

    def is_admin(self) -> bool:
        """Является ли администратором? (роль ADMIN_ROLE_NAME)"""
        return self.has_role(ADMIN_ROLE_NAME)

    def has_permission(self, permission_name: str) -> bool:
        """
        Есть ли у пользователя право permission_name.

        Аксиома: администратор имеет ЛЮБОЕ право (на все эндпоинты по умолчанию),
        независимо от Role.permissions. Для остальных — объединение прав всех
        ролей пользователя.
        """
        if self.is_admin():
            return True
        return any(
            permission_name in (role.permissions or [])
            for role in self.roles
        )

    # ── Мягкое удаление ──
    def soft_delete(self, deleted_by_user_id: int):
        """Пометить удалённым."""
        self.is_deleted = True
        self.deleted_at = utc_now()
        self.deleted_by = deleted_by_user_id
        self.is_active = False

    def restore(self):
        """Восстановить."""
        self.is_deleted = False
        self.deleted_at = None
        self.deleted_by = None
        self.is_active = True

    def __repr__(self):
        return f"<User {self.username}>"


# ═══════════════════════════════════════════════════════════════
# МОДЕЛЬ: LDAPServer
# ═══════════════════════════════════════════════════════════════
class LDAPServer(Base):
    """
    Конфигурация LDAP-сервера.

    Хранится в БД (не в .env), чтобы:
    - иметь несколько серверов (разные домены)
    - управлять приоритетом
    - вкл/выкл без перезапуска
    - хранить bind-пароль зашифрованным
    """

    __tablename__ = "ldap_servers"

    # ── Основные поля ──
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    host: Mapped[str] = mapped_column(String(128))
    port: Mapped[int] = mapped_column(Integer, default=389)          # 389 (LDAP) / 636 (LDAPS)
    domain: Mapped[str | None] = mapped_column(String(100))
    base_dn: Mapped[str | None] = mapped_column(String(200))
    use_ssl: Mapped[bool] = mapped_column(Boolean, default=False)

    # ── Bind-учётка (для админских операций) ──
    bind_username: Mapped[str | None] = mapped_column(String(100))
    bind_password_encrypted: Mapped[str | None] = mapped_column(Text)

    # ── Поиск ──
    search_filter: Mapped[str] = mapped_column(String(256), default="(objectClass=person)")

    # ── Статус ──
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    priority: Mapped[int] = mapped_column(Integer, default=1)        # 1 = высший
    auto_login_enabled: Mapped[bool] = mapped_column(Boolean, default=True)

    # ── Даты ──
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)

    # ── Свойство: полный URL ──
    @property
    def server_url(self) -> str:
        """ldap://host:port или ldaps://host:port."""
        protocol = "ldaps" if self.use_ssl else "ldap"
        return f"{protocol}://{self.host}:{self.port}"

    # ── Шифрование пароля ──
    def set_bind_password(self, password: str):
        """Зашифровать и сохранить bind-пароль (пустой → None)."""
        if not password:
            self.bind_password_encrypted = None
            return
        self.bind_password_encrypted = SimpleEncryptionService.encrypt(password)

    def get_bind_password(self) -> str:
        """Расшифровать bind-пароль (ошибка → '')."""
        if not self.bind_password_encrypted:
            return ""
        try:
            return SimpleEncryptionService.decrypt(self.bind_password_encrypted)
        except Exception:
            return ""

    # ── Валидация ──
    def validate(self) -> tuple[bool, str]:
        """Проверить корректность. Возвращает (ok, сообщение)."""
        if not self.name or not self.name.strip():
            return False, "Имя сервера обязательно"
        if not (1 <= self.port <= 65535):
            return False, "Порт должен быть в диапазоне 1-65535"
        if self.priority < 1:
            return False, "Приоритет должен быть >= 1"
        return True, "OK"

    # ── Класс-метод: активные серверы ──
    @classmethod
    def get_active_servers(cls):
        """Все активные серверы, отсортированные по приоритету."""
        # ВНИМАНИЕ: в async-версии этот метод перенесём в сервис,
        # потому что .query() синхронный. Пока оставляем как есть —
        # на Этапе 6 заменим на await db.execute(select(...))
        raise NotImplementedError(
            "В async-версии используй ldap_service.get_active_servers(db)"
        )

    def __repr__(self):
        return f"<LDAPServer {self.name} ({self.host})>"


# ═══════════════════════════════════════════════════════════════
# МОДЕЛЬ: RefreshToken
# ═══════════════════════════════════════════════════════════════
class RefreshToken(Base):
    """
    Refresh-токен для продления сессии.

    Хранится в БД, чтобы можно было:
    - отозвать (revoke) токен досрочно;
    - отслеживать активные сессии;
    - сделать «выход со всех устройств».

    ВАЖНО: в БД хранится НЕ сам токен, а его ХЭШ (token_hash).
    Сам токен — случайная строка, которую знает только клиент.
    """

    __tablename__ = "refresh_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)    
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id"), nullable=False)           # Какому пользователю принадлежит токен
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)                # Хэш токена (sha256 → 64 символа). Уникальный — один токен = одна запись.
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)           # Когда токен истекает
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utc_now)          # Когда создан
    revoked: Mapped[bool] = mapped_column(Boolean, default=False)                                   # Отозван ли токен (при logout / смене пароля / блокировке)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))                    # Когда отозван (если отозван)
    user: Mapped["User"] = relationship("User")                                                     # Связь с пользователем (не обязательна для логики, но удобно)


# ═══════════════════════════════════════════════════════════════
# МОДЕЛЬ: Permission (права ролей для эндпойнтов)
# ═══════════════════════════════════════════════════════════════
class Permission(Base):
    """
    Запись об эндпоинте приложения.

    Заполняется АВТОМАТИЧЕСКИ (автопоиск app.routes). Админ решает,
    права ролям — доступ определяется только правами.

    Полное имя права = f"{resource}.{action}" (например "auth.users.edit").
    """

    __tablename__ = "permissions"

    # Уникальность пары (method, path): один эндпоинт = одна строка каталога.
    # Дубли не появятся даже при параллельном старте нескольких процессов.
    __table_args__ = (
        UniqueConstraint("method", "path", name="uq_permissions_method_path"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    namespace: Mapped[str] = mapped_column(String(50), nullable=False)   # модуль: "auth"
    resource: Mapped[str] = mapped_column(String(100), nullable=False)   # группа: users, roles
    action: Mapped[str] = mapped_column(String(50), nullable=False)      # действие: view, create, edit, delete
    method: Mapped[str] = mapped_column(String(10), nullable=False)      # GET, POST, PATCH, DELETE
    path: Mapped[str] = mapped_column(String(200), nullable=False)       # /auth/admin/rest/users/{id}
    is_builtin: Mapped[bool] = mapped_column(Boolean, default=False)     # True = системный (нельзя редактировать)
    description: Mapped[str | None] = mapped_column(String(200))         # пояснение (опционально)

    @property
    def name(self) -> str:
        """Полное имя права: 'auth.users.edit'."""
        return f"{self.namespace}.{self.resource}.{self.action}"

    def __repr__(self):
        return f"<Permission {self.name} ({self.method} {self.path})>"
