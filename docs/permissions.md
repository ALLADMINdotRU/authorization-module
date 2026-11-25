# Права доступа (RBAC на основе эндпоинтов)

## Суть

Гибкое управление доступом: вместо фиксированной роли `admin` —
гранулярные права на уровне отдельных эндпоинтов. Администратор сам
выбирает, какие эндпоинты защищать, и выдаёт права ролям.

Пользователь может, например:
- смотреть список пользователей (`auth.users.view`);
- добавлять пользователей (`auth.users.create`);
- но НЕ редактировать (`auth.users.edit`) и НЕ удалять (`auth.users.delete`).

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
автопоиск эндпоинтов (app.routes)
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

При старте (или по команде) модуль обходит `app.routes` и извлекает
`method` + `path`. Затем по конвенции определяет namespace, resource и action:

| Метод | action |
|-------|--------|
| GET | view |
| POST | create |
| PATCH / PUT | edit |
| DELETE | delete |

namespace — константа модуля (`auth`). Ресурс берётся из первого
значимого сегмента пути (`/auth/admin/rest/users` → `users`).

Специальные эндпоинты (например `/ldap-servers/{id}/test`) помечаются
вручную через `name` роута (`name="ldap_servers.test"`).

Публичные эндпоинты (`/login`, `/refresh`, `/health`, `/docs`) — в БД
с `is_builtin=true` и `protected=false`, их нельзя редактировать.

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

## Принятые решения

| Вопрос | Решение |
|--------|---------|
| Список эндпоинтов | автопоиск из `app.routes` + конвенция `namespace.ресурс.действие` |
| Хранение эндпоинтов | таблица `permissions` с флагом `protected` |
| Права роли | JSON-поле `Role.permissions` (список строк) |
| Проверка доступа | middleware |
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
```
