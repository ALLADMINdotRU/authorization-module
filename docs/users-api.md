# Пользователи (Users API)

## Эндпоинты

Все эндпоинты требуют авторизацию (JWT в HttpOnly-cookie) и право вида
`auth.users.*` (администратор проходит всегда). Базовый префикс —
`/auth/admin/rest/users`.

| Метод | Путь | Описание |
|-------|------|----------|
| GET | `/users` | список пользователей (пагинация) |
| POST | `/users` | создать пользователя (`group_ids`, `role_ids`; default: группа `users` + роль `user`) |
| GET | `/users/{id}` | получить пользователя (`UserAdminRead` с `groups` и `roles`) |
| PATCH | `/users/{id}` | обновить профиль (и `group_ids` / `role_ids`) |
| DELETE | `/users/{id}` | мягкое удаление |
| POST | `/users/{id}/restore` | восстановить удалённого |
| GET | `/users/{id}/roles` | роли пользователя |
| PUT | `/users/{id}/roles` | назначить роли (замена набора) |
| GET | `/users/{id}/groups` | группы пользователя |
| PUT | `/users/{id}/groups` | назначить группы (замена набора) |

Формат пагинации: `Page[T] = { items, total, page, limit, pages }`.
Формат ошибки: `{ "detail", "type", "code" }` + HTTP-статус (см. `api-style.md`).

## Роли и группы пользователя

**Роли — источник прав.** Роли назначаются пользователю напрямую (`user_roles`),
их может быть несколько; права = объединение прав ролей. Управлять можно с двух
сторон: из карточки пользователя (`/users/{id}/roles`) или из карточки роли
(`/roles/{id}/users`, см. `permissions.md`).

**Группы — оргструктура** (отделы/команды), прав не дают. При создании
пользователь всегда добавляется во встроенную группу `users`.

Поля в `UserCreate` / `UserUpdate` (правила одинаковые, как `PUT` — полная
замена списка):

- `role_ids`:
  - при создании отсутствует/`null`/`[]` → только роль `user`;
  - `[1, 3]` → роль `user` + роли 1, 3 (без дублей);
  - при обновлении: поле отсутствует → роли не трогаем; `[]` → очистить;
    `[1, 3]` → заменить;
  - несуществующий id → `role_not_found` (404);
  - нельзя снять роль `admin` с последнего активного администратора →
    `cannot_remove_last_admin` (400);
- `group_ids`:
  - при создании отсутствует/`null`/`[]` → только группа `users`;
  - `[3, 4]` → группа `users` + группы 3, 4;
  - при обновлении: поле отсутствует → не трогаем; `[]` → очистить;
    `[3, 4]` → заменить;
  - несуществующий id → `group_not_found` (404).

### GET /users/{id}/roles — ответ:

```json
{
  "roles": [
    { "id": 2, "name": "user", "description": "Обычный пользователь", "permissions": [] },
    { "id": 5, "name": "operator", "description": "Оператор", "permissions": ["auth.users.view"] }
  ]
}
```

### PUT /users/{id}/roles — тело:

```json
{ "role_ids": [2, 5] }
```

### GET /users/{id}/groups — ответ:

```json
{ "groups": [ { "id": 1, "name": "users", "description": "Пользователи системы", "is_builtin": true } ] }
```

### PUT /users/{id}/groups — тело:

```json
{ "group_ids": [1, 3] }
```

### Создание пользователя с ролями и группами

```json
POST /auth/admin/rest/users
{
  "username": "ivanov",
  "password": "secret",
  "full_name": "Иванов Иван",
  "group_ids": [3, 4],
  "role_ids": [5]
}
```

Ответ — `UserAdminRead` (`UserRead` + `is_deleted`, `deleted_at`, `deleted_by`,
`groups`, `roles`):

```json
{
  "id": 12,
  "username": "ivanov",
  "is_active": true,
  "auth_method": "local",
  "is_deleted": false,
  "groups": [ { "id": 1, "name": "users", "description": "Пользователи системы", "is_builtin": true } ],
  "roles": [ { "id": 2, "name": "user", "description": "Обычный пользователь", "permissions": [] } ]
}
```

### Сохранение профиля + групп/ролей одним запросом

`PATCH /users/{id}` принимает поля профиля, `group_ids` и `role_ids` одним телом:

```json
{ "full_name": "Иванов Иван", "group_ids": [1, 3], "role_ids": [2, 5] }
```

## Удаление пользователя

`DELETE /auth/admin/rest/users/{id}` — мягкое удаление: пользователь не удаляется
физически, а помечается `is_deleted = true`, `deleted_at`, `deleted_by` и
`is_active = false`.

Удаление защищено от опасных действий:

| Код | HTTP | Когда |
|-----|------|-------|
| `cannot_delete_self` | 400 | попытка удалить собственную учётную запись |
| `cannot_delete_builtin_admin` | 400 | попытка удалить встроенного пользователя `admin` |
| `cannot_delete_last_admin` | 400 | удаляемый — последний активный администратор |
| `user_not_found` | 404 | пользователя с таким id нет |
| `unauthorized` | 401 | нет/просрочен токен |
| `forbidden` | 403 | нет права на эндпоинт (например `auth.users.delete`) |

Порядок проверок: сначала «нельзя удалить себя», затем защита встроенного
`admin`, затем «нельзя удалить последнего активного админа». Встроенный `admin`
защищён даже если в системе есть другие администраторы.

Пример ошибки:

```json
{
  "detail": "Нельзя удалить последнего активного администратора",
  "type": "CannotDeleteLastAdmin",
  "code": "cannot_delete_last_admin"
}
```

## Восстановление пользователя

`POST /auth/admin/rest/users/{id}/restore` — сбрасывает флаги мягкого удаления
(`is_deleted = false`, `is_active = true`, `deleted_at = null`, `deleted_by = null`).
Возвращает `UserAdminRead` (с `groups` и `roles`).

Если пользователь не был удалён — ошибка `400 user_not_deleted`
(ранее ошибочно возвращался `404 user_not_found`).

| Код | HTTP | Когда |
|-----|------|-------|
| `user_not_deleted` | 400 | пользователь не был удалён |
| `user_not_found` | 404 | пользователя с таким id нет |
