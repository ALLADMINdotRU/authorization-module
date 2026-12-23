# Модуль авторизации `auth` (FastAPI, async)

Переносимый модуль для аутентификации пользователей (локальная и LDAP), управления пользователями, ролями, группами, правами (RBAC) и LDAP-серверами.

Особенности:
- Полностью асинхронный (async SQLAlchemy + asyncpg)
- JWT-аутентификация (вместо сессий)
- Паттерн «расширение» — модуль не зависит от структуры проекта
- Автодокументация Swagger

---

## Требования

- Python 3.10+
- PostgreSQL

Зависимости:

```
fastapi
uvicorn[standard]
sqlalchemy[asyncio]
asyncpg
pydantic-settings
python-jose[cryptography]
bcrypt
python-multipart
ldap3
cryptography
email-validator
alembic
```

Установка:

```bash
pip install fastapi uvicorn[standard] "sqlalchemy[asyncio]" asyncpg pydantic-settings "python-jose[cryptography]" bcrypt python-multipart ldap3 cryptography email-validator alembic
```


---

## Подключение к проекту

### 1. Скопировать модуль

Скопировать папку `auth/` в корень вашего FastAPI-проекта.

### 2. `.env`

Добавить переменные:

```env
DATABASE_URL=postgresql+asyncpg://user:pass@localhost:5432/db_name
SECRET_KEY=your-secret-key
ENCRYPTION_KEY=<сгенерировать: python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())">
JWT_ALGORITHM=HS256
JWT_EXPIRE_MINUTES=60
```

### 3. Создать корневые файлы

**`config.py`:**

```python
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    DATABASE_URL: str                           # строка подключения к PostgreSQL
    SECRET_KEY: str                             # ключ для подписи JWT-токенов
    ENCRYPTION_KEY: str                         # ключ для шифрования LDAP-паролей в БД
    JWT_ALGORITHM: str = "HS256"                # алгоритм подписи (HS256 = HMAC+SHA256)
    JWT_EXPIRE_MINUTES: int = 60                # время жизни токена в минутах
    LOG_LEVEL: str = "INFO"                     # DEBUG, INFO, WARNING, ERROR

    model_config = {                            # model_config говорит Pydantic откуда читать переменные
        "env_file": ".env",                     # читать из файла .env
        "env_file_encoding": "utf-8",           # кодировка файла
    }

settings = Settings()
```

**`database.py`:**

```python
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import DeclarativeBase
from config import settings

engine = create_async_engine(settings.DATABASE_URL, echo=False)

AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

class Base(DeclarativeBase):
    pass

async def get_db():
    async with AsyncSessionLocal() as db:
        yield db
```

**`main.py`:**

```python
from fastapi import FastAPI

from config import settings
from database import get_db, AsyncSessionLocal

from auth import AuthModule
from auth.seed import seed_defaults
from auth.permissions import sync_permissions

app = FastAPI(title="My App")

@app.on_event("startup")
async def on_startup():
    # Таблицы создаёт Alembic: alembic upgrade head (при деплое/перед запуском).
    # Здесь — seed (роли, группа users, админ) и актуализация каталога прав.
    async with AsyncSessionLocal() as db:
        await seed_defaults(db)
        await sync_permissions(db, app)

# Подключаем модуль (router = protected_router: RBAC-проверка встроена)
auth_module = AuthModule()
auth_module.init_app(app=app, settings=settings, get_db=get_db)
app.include_router(auth_module.router)
```

### 4. Запуск

```bash
alembic upgrade head      # создать/обновить таблицы (миграции)
uvicorn main:app --reload
```

Swagger: `http://localhost:8000/docs`

### 5. Учётные данные по умолчанию

- Логин: `admin`
- Пароль: `admin`

---

## Маршруты

Доступ к эндпоинтам — **по правам** (RBAC). Роутер модуля создаётся через
`protected_router` (`auth/rbac.py`), поэтому каждый эндпоинт проверяется
зависимостью `require_route_permission` по имени права
`namespace.resource.action`, вычисленному из сматченного маршрута.
Администратор имеет любое право по умолчанию (аксиома в `User.has_permission`).
Подробности — `docs/permissions.md`.

### 🔓 Публичные (`@public_endpoint` — RBAC не применяется)

| URL | Метод | Описание |
|-----|-------|----------|
| `/auth/login` | POST | Вход (form-data: username, password) → ставит HttpOnly-cookie (access + refresh) |
| `/auth/refresh` | POST | Ротация токенов по refresh-cookie |
| `/auth/logout` | POST | Отзыв refresh + удаление cookie |
| `/auth/me` | GET | Профиль + `permissions` + `is_admin` (требует cookie) |
| `/auth/users/{user_id}/photo` | GET | Фото пользователя (любому залогиненному) |

### 🛡️ Защищённые (право по маршруту; админ — всегда)

| URL | Права | Описание |
|-----|-------|----------|
| `/auth/admin/rest/users`, `/users/{id}` | `auth.users.*` | Пользователи (CRUD, restore, photo; default: группа `users` + роль `user`) |
| `/auth/admin/rest/users/{id}/roles` | `auth.users.roles` | Роли пользователя (источник прав) |
| `/auth/admin/rest/users/{id}/groups` | `auth.users.groups` | Группы пользователя (оргструктура) |
| `/auth/admin/rest/roles`, `/roles/{id}` | `auth.roles.*` | Роли (CRUD) |
| `/auth/admin/rest/roles/{id}/permissions` | `auth.roles.permissions` | Права роли |
| `/auth/admin/rest/roles/{id}/users` | `auth.roles.users` | Пользователи роли |
| `/auth/admin/rest/groups`, `/groups/{id}` | `auth.groups.*` | Группы (CRUD; прав не дают) |
| `/auth/admin/rest/groups/{id}/users` | `auth.groups.users` | Участники группы |
| `/auth/admin/rest/ldap-servers`, `.../{id}` | `auth.ldap-servers.*` | LDAP-серверы (CRUD, test, users, import) |
| `/auth/admin/rest/permissions` | `auth.permissions.view` | Каталог эндпоинтов |

---

## Как войти через Swagger

1. Открыть `/docs`
2. Найти `POST /auth/login` → **Try it out**
3. Ввести `username` / `password` (`admin` / `admin`) → **Execute**
4. Сервер ставит HttpOnly-cookie (`access_token`, `refresh_token`) в браузер —
   копировать токен и нажимать Authorize не нужно
5. Защищённые роуты доступны: cookie отправляется браузером автоматически

---

## Структура модуля

```
auth/
├── __init__.py       # AuthModule (паттерн "расширение")
├── models.py         # User, Role, Group, LDAPServer, RefreshToken, Permission
├── schemas.py        # Pydantic-схемы
├── security.py       # JWT, get_current_user, require_permission
├── rbac.py           # проверка прав по маршруту (protected_router, require_route_permission)
├── permissions.py    # автопоиск эндпоинтов, каталог permissions, public_endpoint
├── deps.py           # "мост" для get_db
├── seed.py           # роли, группа users и админ при старте
├── ldap/             # LDAP-библиотека (синхронная, без Flask)
├── services/         # async бизнес-логика
├── routers/          # APIRouter'ы
└── utils/            # encryption.py (Fernet)
```

---

## Ключевые паттерны

### 1. Паттерн «расширение»

Модуль не импортирует ничего из корневого проекта. Всё нужное корень передаёт через `init_app()`:

```python
auth_module.init_app(app, settings, get_db)
```

### 2. Внедрение зависимостей через Depends

```python
async def my_route(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_current_active_user),
):
    ...
```

Права проверяются автоматически по маршруту (`require_route_permission`,
встроена в `protected_router`); публичные эндпоинты помечаются
`@public_endpoint`. Ролевых проверок в коде нет — права раздаются ролям
в админке (админ имеет любое право по умолчанию).

### 3. async SQLAlchemy

- Все запросы: `await db.execute(select(...))`
- Связи грузить явно: `.options(selectinload(User.roles), selectinload(User.groups))` (роли — права, группы — оргструктура)
- Коммит асинхронный: `await db.commit()`

### 4. LDAP обёрнут в run_in_executor

LDAP-библиотека синхронная, поэтому её вызовы оборачиваются в потоки, чтобы не блокировать event loop.

---

## Переход на другой проект

Модуль полностью переносимый — просто скопируй папку `auth/` и вызови `init_app()` в новом проекте. Никаких правок внутри модуля не требуется.
