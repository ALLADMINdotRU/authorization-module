# Права доступа (RBAC на основе эндпоинтов)

> Версия: 1.4 · Дата: 22.12.2026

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

1. `init_app` — модуль подключает свои роутеры и настройки
   (таблицы создаёт Alembic, `alembic upgrade head`).
2. `on_startup` выполняет:
   - `seed` — роли `admin`/`user` и пользователь `admin` (пароль `admin`);
   - `sync_permissions` — автопоиск: обходит эффективные маршруты приложения и
     приводит каталог `permissions` к актуальному состоянию: добавляет новые
     эндпоинты, обновляет `namespace/resource/action` у изменившихся и удаляет
     устаревшие строки (эндпоинт удалён или стал публичным). Публичные
     (`@public_endpoint`) не попадают в каталог.

### При запросе к эндпоинту

Проверку выполняет зависимость `require_route_permission` (`auth/rbac.py`),
встроенная в роутер модуля через `protected_router(...)`.
Она срабатывает **после** роутинга, когда FastAPI уже нашёл маршрут:

```
запрос → FastAPI нашёл маршрут (route.path_format, метод)
        │
        ▼ require_route_permission
        │
        ├── @public_endpoint ─────────► пропустить (RBAC не применяется)
        ├── имя права = build_permission_name(path_format, method)
        │   (тот же classify_path, что у sync_permissions)
        │
        ├── нет/неверный токен ───────► 401 Unauthorized
        ├── пользователь неактивен ───► InactiveUser (400)
        └── user.has_permission("namespace.resource.action")?
            (админ — всегда, аксиома; иначе — права ролей его групп)
                ├── да ──► разрешено
                └── нет ─► 403 Forbidden
```

Таблица `permissions` при проверке **не читается** — это справочник для
админки (чекбоксы прав в форме роли). Проверка идёт по имени права,
вычисленному из сматченного маршрута, поэтому параметризованные пути
(`/tickets/{ticket_id}/status`) защищены так же, как статические.

### Настройка прав (админ)

1. Форма роли — выдать права (чекбоксы) → сохраняются в
   `Role.permissions` (JSON-список строк).

### Общая схема

```
ЗАПУСК                          НАСТРОЙКА
──────                          ─────────
init_app ──► роутеры            админ:
on_startup:                        └─ форма роли:
   seed (роли, админ)                  выдать права (чекбоксы)
   sync_permissions                    → Role.permissions (JSON)
   (маршруты → permissions)
        │                                   │
        ▼                                   ▼
каталог permissions ──► РАБОТА ──► require_route_permission проверяет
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
автопоиск по эффективным маршрутам (collect_endpoints)
        ↓
каталог permissions (справочник для админки; в проверке не участвует)
        ↓
роли получают права (JSON-список строк "auth.resource.action")
        ↓
require_route_permission (встроена в protected_router) проверяет
каждый запрос по имени права, вычисленному из сматченного маршрута
        ↓
фронт получает permissions + is_admin через /auth/me (скрывает кнопки)
```

## Таблицы БД

### `permissions` — каталог эндпоинтов (заполняется автопоиском)

> Справочник для админки (список прав/чекбоксы). В проверке доступа
> на запросе не участвует: право вычисляется из сматченного маршрута.
> Уникальность пары `(method, path)` обеспечена на уровне БД
> (`uq_permissions_method_path`) — дублей строк не будет даже при
> параллельном старте нескольких процессов.

| Колонка | Тип | Описание |
|---------|-----|----------|
| id | int PK | |
| namespace | str(50) | модуль: `auth` |
| resource | str(100) | группа: `users`, `roles` |
| action | str(50) | действие: `view`, `create`, `edit`, `delete`, `test` |
| method | str(10) | `GET`, `POST`, `PATCH`, `DELETE` |
| path | str(200) | `/auth/admin/rest/users/{id}` |
| is_builtin | bool | служебный флаг (сейчас всегда `false`; публичные в каталог не попадают) |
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
- Проверка права: `user.has_permission("auth.users.view")` — объединение
  `Role.permissions` всех ролей всех групп пользователя (админ — всегда,
  аксиома).

## Автопоиск эндпоинтов

При старте (или по команде) модуль обходит **эффективные маршруты**
приложения (`_iter_effective_routes` в `auth/permissions.py`): в FastAPI
0.141+ `include_router` не «расплющивает» маршруты, поэтому полные шаблоны
путей (с префиксами) берутся из `effective_route_contexts()`, для старых
версий — из `app.routes`. Пропускаются публичные (`@public_endpoint`),
`HEAD` и служебные корневые пути. Затем из `method` + `path` по конвенции
определяются namespace, resource и action:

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

### Публичные эндпоинты (`@public_endpoint`)

Эндпоинты, которые **не попадают** в таблицу `permissions` и не проверяются
RBAC-зависимостью, помечаются декоратором `@public_endpoint`
(`auth/permissions.py`, реэкспорт из `auth/rbac.py`):

```python
@router.post("/login")
@public_endpoint
@limiter.limit(get_login_limit)
async def login(...):
    ...
```

Важно: декоратор ставить **верхним** (сразу под `@router.post`), чтобы флаг
оказался на финальной обёртке (например, после `@limiter.limit`).

Сейчас публичные:

- `/auth/login`, `/auth/refresh`, `/auth/logout` — вход / обновление / выход;
- `/auth/me` — профиль (сам эндпоинт проверяет `get_current_active_user`);
- `/auth/users/{user_id}/photo` — фото пользователя (любому залогиненному).

Корневые/служебные пути (`/`, `/health`, `/docs`, `/openapi.json`, `/redoc`)
отсеиваются списком `EXCLUDED_PATHS` — они объявлены вне роутеров модулей.

## Проверка доступа (route-aware dependency)

На каждый запрос (`require_route_permission`, `auth/rbac.py`):

1. FastAPI находит маршрут; зависимость берёт эффективный маршрут
   с полным шаблоном пути (`route.path_format`) и метод;
2. если эндпоинт помечен `@public_endpoint` → проверка не выполняется;
3. имя права = `build_permission_name(path_format, method)`
   (`namespace.resource.action`, тот же `classify_path`, что у автопоиска);
4. извлечь токен из cookie и загрузить пользователя (кэш в `request.state`,
   один запрос к БД на запрос):
   - нет/неверный токен → `401 Unauthorized`;
   - пользователь неактивен → `InactiveUser` (400);
5. проверить `user.has_permission("namespace.resource.action")`:
   - есть → пропустить;
   - нет → `403 Forbidden` (`detail`: `Недостаточно прав (требуется право ...)`).

### Аксиома: администратор имеет все права

Правило «у администратора есть любое право» зашито в одном месте —
`User.has_permission()` (`auth/models.py`):

```python
if self.is_admin():
    return True
```

Поэтому:
- `require_route_permission` и `require_permission` просто вызывают
  `has_permission(...)` — отдельных `if user.is_admin()` в проверках нет;
- бизнес-логика (включая `tickets`) проверяет права через
  `user.has_permission("...")` — админ проходит автоматически;
- `Role.permissions` у роли `admin` **не заполняется** (список может быть пустым);
- в `/auth/me` для фронта отдаётся флаг `is_admin: true` (см. ниже).

Имена `admin` (роль, группа `admins`, логин встроенного админа) вынесены в
`auth/constants.py` (`ADMIN_ROLE_NAME`, `ADMIN_GROUP_NAME`,
`BUILTIN_ADMIN_USERNAME`) и защищены от переименования/удаления через API.
⚠️ На **существующей БД** их менять нельзя без миграции данных и правки фронта
(фронт сравнивает имя роли со строкой `"admin"`) — подробнее в
`docs/tech-debt.md`.

Middleware `PermissionsMiddleware` (`auth/middleware/permissions.py`) **удалён**:
сопоставление URL-строки с шаблоном давало баги (`{id}` vs `{user_id}`)
и fail-open, когда permission не находился.

### «Повышающие» права

Управление ролями, правами, группами и составом групп фактически позволяет
выдавать полномочия (в т.ч. себе). Права `auth.roles.*`, `auth.permissions.*`,
`auth.groups.roles`, `auth.groups.users`, `auth.users.groups` нужно раздавать
осознанно. По умолчанию у роли `user` таких прав нет.

### Проверка по праву через Depends (точечно)

Роли в коде не проверяются — права раздаются ролям в админке. Для особых
случаев остаётся фабрика зависимости `require_permission` в
`auth/security.py` (админ проходит всегда; может **вернуть пользователя** в
роут — для логики вроде `current_user.id`):

```python
@router.get("/operator-panel")
async def panel(user: User = Depends(require_permission("auth.users.view"))):
    ...
```

| Зависимость | Что проверяет | Пример |
|-------------|---------------|--------|
| `require_permission("auth.users.view")` | конкретное право (админ — всегда) | `Depends(require_permission("auth.users.view"))` |

Основная проверка — `require_route_permission` (по сматченному маршруту,
автоматически для всех роутов модуля). Точечные ролевые утилиты
(`admin_required`, `require_role`, `require_any_role`) удалены: роль — это
контейнер прав, «только для роли X» делается правом, выданным этой роли
в админке.

### Подключение модуля: `protected_router`

Роутер модуля создаётся через `protected_router` (`auth/rbac.py`) — проверка
прав встроена, забыть её нельзя:

```python
from auth.rbac import protected_router

class TicketsModule:
    def __init__(self):
        self.router = protected_router(prefix="/tickets")
```

- все эндпоинты модуля защищены по умолчанию (fail-closed);
- публичные помечаются `@public_endpoint` (в каталог не попадают);
- свои дополнительные `dependencies=[...]` можно передать — они добавятся
  к встроенной проверке.

## Права пользователя

Фронт получает права текущего пользователя через `/auth/me`
(объединение по всем ролям) + флаг `is_admin`:

```json
{
  "username": "ivanov",
  "permissions": ["auth.users.view", "auth.users.create"],
  "is_admin": false
}
```

Для администратора: `"is_admin": true`, а `permissions` может быть пустым —
у админа все права по умолчанию (аксиома), список прав ему ни к чему.
Фронт по `is_admin`/`permissions` скрывает кнопки и пункты меню. Реальную
защиту делает `require_route_permission` на бэке (фронт — только для удобства).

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
`permissions` всех ролей всех групп пользователя (админ — любое право,
аксиома).

Новый пользователь всегда попадает в группу `users` (базовая группа «для всех
вошедших») — и при создании (`create_user`), и при импорте из LDAP. При создании
локального пользователя можно дополнительно назначить группы, передав `group_ids`
в теле `POST /auth/admin/rest/users` (к `users` они добавляются).

## Принятые решения

| Вопрос | Решение |
|--------|---------|
| Список эндпоинтов | автопоиск по эффективным маршрутам + конвенция `namespace.ресурс.действие` |
| Хранение эндпоинтов | таблица `permissions` — каталог для админки (в проверке не участвует) |
| Права роли | JSON-поле `Role.permissions` (список строк) |
| Проверка прав роли | имена сверяются с каталогом `permissions`; неизвестные → 400 `unknown_permission` |
| Проверка доступа | route-aware dependency `require_route_permission` (по сматченному маршруту) |
| «Открыт» | `@public_endpoint` (не попадает в каталог и не проверяется RBAC) |
| admin | аксиома: все права (в `User.has_permission`), `Role.permissions` не заполняется, в `/me` — `is_admin: true` |
| Публичные эндпоинты | помечаются `@public_endpoint`, в каталог не попадают |
| Ролевые проверки | `admin_required`, `require_role`, `require_any_role` удалены; доступ только по правам |
| Подключение модулей | `protected_router(prefix=...)` — RBAC-проверка встроена; публичные — `@public_endpoint` |
| Кэш | пользователь кэшируется в рамках запроса (`request.state.current_user`); между запросами кэша нет |

## API

```
GET  /auth/admin/rest/permissions                  — каталог эндпоинтов (чекбоксы)
GET  /auth/admin/rest/roles/{id}/permissions       — права роли
PUT  /auth/admin/rest/roles/{id}/permissions       — сохранить права роли (чекбоксы)
GET  /auth/admin/rest/groups/{id}/roles            — роли группы
PUT  /auth/admin/rest/groups/{id}/roles            — назначить роли группе (замена набора)
GET  /auth/admin/rest/groups/{id}/users            — участники группы
PUT  /auth/admin/rest/groups/{id}/users            — назначить участников группе (замена набора)
GET  /auth/admin/rest/users/{user_id}/groups       — группы пользователя
PUT  /auth/admin/rest/users/{user_id}/groups       — назначить группы пользователю (замена набора)
GET  /auth/me                                      — профиль + permissions + is_admin
```

Права на эти эндпоинты: `auth.permissions.view`, `auth.roles.permissions`,
`auth.groups.roles`, `auth.groups.users`, `auth.users.groups`
(подробности распределения — выше).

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

Имена прав проверяются по каталогу `permissions` (`role_service.validate_permissions`).
Если передано несуществующее право (опечатка, удалённый эндпоинт) — ничего не
сохраняется, ответ 400:

```json
{
  "detail": "Неизвестные права: auth.users.vie",
  "type": "UnknownPermission",
  "code": "unknown_permission"
}
```

Та же проверка выполняется при `POST /roles` и `PATCH /roles/{id}` с полем
`permissions` — причём **до** создания/обновления роли, чтобы запрос не
применялся частично.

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
  "permissions": ["auth.users.view", "auth.users.create"],
  "is_admin": false
}
```

У администратора `is_admin: true`, а `permissions` может быть пустым —
все права у него по умолчанию (аксиома).
