# Пользователи (Users API)

## Эндпоинты

Все эндпоинты требуют авторизацию (JWT в HttpOnly-cookie) и роль `admin`.
Базовый префикс — `/auth/admin/rest/users`.

| Метод | Путь | Описание |
|-------|------|----------|
| GET | `/users` | список пользователей (пагинация) |
| POST | `/users` | создать пользователя (можно передать `group_ids`) |
| GET | `/users/{id}` | получить пользователя (`UserAdminRead` с `groups`) |
| PATCH | `/users/{id}` | обновить профиль (и `group_ids`) |
| DELETE | `/users/{id}` | мягкое удаление |
| POST | `/users/{id}/restore` | восстановить удалённого |
| GET | `/users/{id}/groups` | группы пользователя |
| PUT | `/users/{id}/groups` | назначить группы |

Формат пагинации: `Page[T] = { items, total, page, limit, pages }`.
Формат ошибки: `{ "detail", "type", "code" }` + HTTP-статус (см. `api-style.md`).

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
| `forbidden` | 403 | нет роли admin |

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
Возвращает `UserAdminRead` (с `groups`).

Если пользователь не был удалён — ошибка `400 user_not_deleted`
(ранее ошибочно возвращался `404 user_not_found`).

| Код | HTTP | Когда |
|-----|------|-------|
| `user_not_deleted` | 400 | пользователь не был удалён |
| `user_not_found` | 404 | пользователя с таким id нет |
