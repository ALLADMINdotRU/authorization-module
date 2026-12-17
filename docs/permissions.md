# Права доступа (RBAC на основе эндпоинтов)

> Версия: 1.2 · Дата: 12.08.2026

## Суть

Гибкое управление доступом: вместо фиксированной роли `admin` —
гранулярные права на уровне отдельных эндпоинтов. Администратор
выдаёт права ролям.

Пользователь может, например:
- смотреть список пользователей (`auth.users.view`);
- добавлять пользователей (`auth.users.create`);
- но НЕ редактировать (`auth.users.edit`) и НЕ удалять (`auth.users.delete`).

## Принцип работы (от старта)

### При запуске приложения

1. `init_app` — модуль подключает свои роутеры и настройки.
2. `on_startup` выполняет:
   - `create_all` — создаёт таблицы (если их нет);
   - `seed` — роли `admin`/`user` и пользователь `admin` (пароль `admin`);
   - `sync_permissions` — автопоиск: собирает все эндпоинты из
     `app.openapi()` и кладёт их в таблицу `permissions`.

### При запросе к эндпоинту

Каждый запрос проходит через `PermissionsMiddleware` (`auth/middleware/permissions.py`, подключается в `main.py` через `add_middleware(...)`):

```
запрос (method, path)
        │
        ▼
найти permission по (method, path)
        │
        ├── не найден ───────────────► открыт
        └── найден
                │
                ├── нет токена ─────────────► 401
                ├── пользователь admin ─────► разрешено (всегда)
                └── иначе: есть ли "namespace.resource.action"
                    в правах ролей пользователя?
                        ├── да ──► разрешено
                        └── нет ─► 403 Forbidden
```

### Настройка прав (админ)

1. Форма роли — выдать права (чекбоксы) → сохраняются в
   `Role.permissions` (JSON-список строк).

### Общая схема

```
ЗАПУСК                          НАСТРОЙКА
──────                          ─────────
init_app ──► роутеры            админ:
on_startup:                        └─ форма роли:
   create_all (таблицы)               выдать права (чекбоксы)
   seed (роли, админ)                  → Role.permissions (JSON)
   sync_permissions
   (app.openapi → permissions)
        │                                   │
        ▼                                   ▼
таблица permissions ──► РАБОТА ──► middleware проверяет
```

## Ключевые понятия

| Понятие | Что это | Пример |
|---------|---------|--------|
| **namespace** | модуль (префикс права) | `auth` |
| **resource** | группа эндпоинтов (ресурс) | `users`, `roles`, `ldap_servers` |
| **action** | действие над ресурсом | `view`, `create`, `edit`, `delete`, `test` |
| **permission** | полное право = `namespace.resource.action` | `auth.users.edit` |

Право — это строка `"namespace.resource.action"`. Модуль не знает заранее,
какие права будут в проекте: список эндпоинтов собирается автоматически.

## Архитектура

```
автопоиск эндпоинтов (app.openapi())
        ↓
таблица permissions (каталог эндпоинтов)
        ↓
роли получают права (JSON-список строк "auth.resource.action")
        ↓
middleware проверяет доступ на каждом запросе
        ↓
фронт получает права через /auth/me (скрывает кнопки)
```

## Таблицы БД

### `permissions` — эндпоинты (заполняется автопоиском)

| Колонка | Тип | Описание |
|---------|-----|----------|
| id | int PK | |
| namespace | str(50) | модуль: `auth` |
| resource | str(100) | группа: `users`, `roles` |
| action | str(50) | действие: `view`, `create`, `edit`, `delete`, `test` |
| method | str(10) | `GET`, `POST`, `PATCH`, `DELETE` |
| path | str(200) | `/auth/admin/rest/users/{id}` |
| is_builtin | bool | `true` = системный (`/login`, `/refresh`) — нельзя редактировать |
| description | str(200) \| null | пояснение |

- Уникальность: `(method, path)`.
- Полное имя права вычисляется: `f"{namespace}.{resource}.{action}"`.

### `Role.permissions` — права роли (JSON-поле)

Права роли хранятся **JSON-массивом строк** прямо в таблице `roles`
(без отдельной таблицы-связки):

| Колонка | Тип | Описание |
|---------|-----|----------|
| permissions | JSON | список строк `"auth.users.view"` |

Пример:
```json
["auth.users.view", "auth.users.create"]
```

- Одна строка покрывает все эндпоинты этого действия
  (например `auth.users.view` = `GET /users` и `GET /users/{id}`).
- Проверка права: `"auth.users.view" in role.permissions`.

## Автопоиск эндпоинтов

При старте (или по команде) модуль собирает эндпоинты из `app.openapi()`
(он возвращает полные пути всех эндпоинтов, включая вложенные роутеры),
извлекает `method` + `path` и по конвенции определяет namespace, resource и action:

| Метод | action |
|-------|--------|
| GET | view |
| POST | create |
| PATCH / PUT | edit |
| DELETE | delete |

namespace берётся из первого сегмента пути (`/auth/...` → `auth`,
`/orders/...` → `orders`) — так права автоматически неймспейсятся
по модулю.

### Суффиксы (действия в пути)

resource и action определяются разбором пути **относительно фигурных
скобок** `{param}`:

- **до первой `{`** — статическая часть, последний сегмент = **resource**;
- **после первой `}`** — суффикс. Если он есть — это **action**
  (переопределяет HTTP-метод);
- **если суффикса нет** — action берётся из HTTP-метода (таблица выше).

Примеры:

| Путь + метод | resource | action | Право |
|--------------|----------|--------|-------|
| `GET /users` | `users` | `view` (метод) | `auth.users.view` |
| `PATCH /users/{id}` | `users` | `edit` (метод) | `auth.users.edit` |
| `POST /users/{id}/restore` | `users` | `restore` (суффикс) | `auth.users.restore` |
| `POST /ldap-servers/{id}/test` | `ldap_servers` | `test` (суффикс) | `auth.ldap_servers.test` |
| `PUT /roles/{id}/permissions` | `roles` | `permissions` (суффикс) | `auth.roles.permissions` |

Так суффиксные эндпоинты распознаются автоматически — без заранее
заданного списка суффиксов (работает для любых модулей).

### Исключённые эндпоинты (EXCLUDED_PATHS)

Эндпоинты, которые **не попадают** в таблицу `permissions` (всегда доступны,
не защищаются правами роли):

- `/auth/login`, `/auth/refresh`, `/auth/logout` — вход / обновление / выход;
- `/auth/me` — профиль текущего пользователя;
- `/health`, `/` — проверка жизни;
- `/docs`, `/openapi.json`, `/redoc` — Swagger (служебные).

Эти эндпоинты задаются списком `EXCLUDED_PATHS` в `permissions.py` и
отсеиваются при автопоиске — в БД они не попадают вовсе.

## Проверка доступа (middleware)

На каждый запрос:

1. найти в `permissions` запись по `(method, path)`;
2. не нашли → открыт (пропускаем);
3. нашли → извлечь токен из cookie:
   - нет токена → `401 Unauthorized`;
   - токен есть, но пользователь не найден в БД → `401 Unauthorized`;
4. пользователь admin → разрешено (всегда);
5. иначе проверить, есть ли у ролей пользователя строка
   `"auth.resource.action"` в `Role.permissions`:
   - есть → пропустить;
   - нет → `403 Forbidden`.

Роль `admin` автоматически имеет все права (hardcode, не через таблицу).

### Проверка по роли/праву через зависимости (Depends)

Помимо middleware есть точечная проверка — зависимости в `auth/security.py`,
объявленные прямо в сигнатуре эндпоинта:

```python
@router.get("/operator-panel")
async def panel(user: User = Depends(require_role("operator"))):
    ...
```

| Зависимость | Что проверяет | Пример |
|-------------|---------------|--------|
| `admin_required` | только роль `admin` | `Depends(admin_required)` |
| `require_role("operator")` | конкретная роль | `Depends(require_role("operator"))` |
| `require_any_role("a", "b")` | хотя бы одна из ролей | `Depends(require_any_role("admin", "operator"))` |
| `require_permission("auth.users.view")` | конкретное право (admin bypass) | `Depends(require_permission("auth.users.view"))` |

Разница с middleware:

- middleware проверяет **по правам** из таблицы `permissions`, настраивается
  админом без передеплоя;
- `Depends` проверяет **по роли** (или праву), жёстко задано в коде, и может
  **вернуть пользователя** в роут (для логики вроде `admin.id`).

## Права пользователя

Фронт получает права текущего пользователя через `/auth/me`
(объединение по всем ролям):

```json
{
  "username": "ivanov",
  "permissions": ["auth.users.view", "auth.users.create"]
}
```

Фронт по этому списку скрывает кнопки/пункты меню. Реальную защиту
делает middleware на бэке (фронт — только для удобства).

## Назначение групп пользователю

Права выдаются не напрямую, а через группы: роль привязывается к группе,
а группа — к пользователю (модель «роль → группа → пользователь»).
Права пользователя = объединение прав всех ролей всех его групп.

Эндпоинты групп:

| Метод | URL | Назначение |
|-------|-----|------------|
| `GET` | `/auth/admin/rest/users/{user_id}/groups` | группы пользователя |
| `PUT` | `/auth/admin/rest/users/{user_id}/groups` | назначить группы (замена набора) |

`PUT` принимает **полный** список id групп и делает его текущим:

```json
{ "group_ids": [1, 3] }
```

Ответ — `{"groups": [ { "id": 3, "name": "Отдел продаж", ... }, ... ]}`.

Сервисная функция — `user_service.set_user_groups(db, user, group_ids)`.
Метод `User.has_permission(name)` проверяет право через объединение
`permissions` всех ролей всех групп пользователя.

Новый пользователь всегда попадает в группу `users` (базовая группа «для всех
вошедших») — и при создании (`create_user`), и при импорте из LDAP. При создании
локального пользователя можно дополнительно назначить группы, передав `group_ids`
в теле `POST /auth/admin/rest/users` (к `users` они добавляются).

## Принятые решения

| Вопрос | Решение |
|--------|---------|
| Список эндпоинтов | автопоиск из `app.openapi()` + конвенция `namespace.ресурс.действие` |
| Хранение эндпоинтов | таблица `permissions` (каталог эндпоинтов) |
| Права роли | JSON-поле `Role.permissions` (список строк) |
| Проверка доступа | middleware (по правам) + Depends (require_role/require_permission) |
| «Открыт» | доступен любому авторизованному |
| admin | все права автоматически |
| Публичные эндпоинты | `is_builtin=true`, нельзя редактировать |
| Кэш | пока без кэша |

## API

```
GET  /auth/admin/rest/permissions       — список эндпоинтов
GET  /auth/admin/rest/roles/{id}/permissions   — права роли
PUT  /auth/admin/rest/roles/{id}/permissions   — сохранить права роли (чекбоксы)
GET  /auth/me                            — профиль + permissions пользователя
GET  /auth/admin/rest/users/{user_id}/roles  — роли пользователя
PUT  /auth/admin/rest/users/{user_id}/roles  — назначить роли (замена набора)
```

### Форматы запросов/ответов

#### Сохранить права роли

```
PUT /auth/admin/rest/roles/{id}/permissions
```

Тело:
```json
{ "permissions": ["auth.users.view", "auth.users.create"] }
```

Ответ:
```json
{ "permissions": ["auth.users.view", "auth.users.create"] }
```

#### Создать роль с правами

```
POST /auth/admin/rest/roles
```

Тело:
```json
{
  "name": "operator",
  "description": "Оператор",
  "permissions": ["auth.users.view"]
}
```

#### Редактировать роль (имя + права)

```
PATCH /auth/admin/rest/roles/{id}
```

Тело:
```json
{
  "name": "operator",
  "permissions": ["auth.users.view"]
}
```

#### Права пользователя

```
GET /auth/me
```

Ответ:
```json
{
  "username": "ivanov",
  "permissions": ["auth.users.view", "auth.users.create"]
}
```
