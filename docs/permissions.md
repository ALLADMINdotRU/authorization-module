# Права доступа (RBAC на основе эндпоинтов)

> Версия: 1.1 · Дата: 12.08.2026

## Суть

Гибкое управление доступом: вместо фиксированной роли `admin` —
гранулярные права на уровне отдельных эндпоинтов. Администратор сам
выбирает, какие эндпоинты защищать, и выдаёт права ролям.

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
     `app.openapi()` и кладёт их в таблицу `permissions`
     (каждый с `protected=true` — по умолчанию закрыт).

### При запросе к эндпоинту

Каждый запрос проходит через `PermissionsMiddleware` (`auth/middleware/permissions.py`, подключается в `main.py` через `add_middleware(...)`):

```
запрос (method, path)
        │
        ▼
найти permission по (method, path)
        │
        ├── не найден ───────────────► открыт
        ├── protected=false ─────────► открыт
        └── protected=true
                │
                ├── пользователь admin ─► разрешено (всегда)
                └── иначе: есть ли "namespace.resource.action"
                    в правах ролей пользователя?
                        ├── да ──► разрешено
                        └── нет ─► 403 Forbidden
```

### Настройка прав (админ)

1. Раздел «Права доступа» — переключить `protected` у эндпоинта
   (защищать / открыть для всех авторизованных).
2. Форма роли — выдать права (чекбоксы) → сохраняются в
   `Role.permissions` (JSON-список строк).

### Общая схема

```
ЗАПУСК                          НАСТРОЙКА
──────                          ─────────
init_app ──► роутеры            админ:
on_startup:                        ├─ «Права доступа»:
   create_all (таблицы)            │     переключить protected
   seed (роли, админ)              └─ форма роли:
   sync_permissions                   выдать права (чекбоксы)
   (app.openapi → permissions)          → Role.permissions (JSON)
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
таблица permissions (каждый эндпоинт + флаг protected)
        ↓
админ отмечает: какие эндпоинты защищать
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
| protected | bool | `true` = защищать, `false` = открыт |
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
3. нашли, `protected=false` → открыт (пропускаем);
4. нашли, `protected=true` → проверить, есть ли у ролей пользователя
   строка `"auth.resource.action"` в `Role.permissions`:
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

## Назначение ролей пользователю

Роль на пользователя навешивается через связочную таблицу `user_roles`
(many-to-many: у пользователя несколько ролей, у роли — несколько
пользователей). Эндпоинты:

| Метод | URL | Назначение |
|-------|-----|------------|
| `GET` | `/auth/admin/rest/users/{user_id}/roles` | роли пользователя |
| `PUT` | `/auth/admin/rest/users/{user_id}/roles` | назначить роли (замена набора) |

`PUT` принимает **полный** список id ролей и делает его текущим:

```json
{ "role_ids": [2, 4] }
```

Ответ — `{"roles": [ { "id": 2, "name": "operator", ... }, ... ]}`.

Сервисная функция — `user_service.set_user_roles(db, user, role_ids)`.
Метод `User.has_permission(name)` проверяет право через объединение
`permissions` всех ролей пользователя.

## Принятые решения

| Вопрос | Решение |
|--------|---------|
| Список эндпоинтов | автопоиск из `app.openapi()` + конвенция `namespace.ресурс.действие` |
| Хранение эндпоинтов | таблица `permissions` с флагом `protected` |
| Права роли | JSON-поле `Role.permissions` (список строк) |
| Проверка доступа | middleware (по правам) + Depends (require_role/require_permission) |
| «Открыт» | доступен любому авторизованному |
| admin | все права автоматически |
| Публичные эндпоинты | `is_builtin=true`, нельзя редактировать |
| Кэш | пока без кэша |

## API

```
GET  /auth/admin/rest/permissions       — список эндпоинтов + статус protected
PATCH /auth/admin/rest/permissions/{id} — переключить protected (защищать/открыть)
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

#### Переключить защиту эндпоинта

```
PATCH /auth/admin/rest/permissions/{id}
```

Тело:
```json
{ "protected": false }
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
