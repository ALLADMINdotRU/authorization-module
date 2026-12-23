# Аутентификация и JWT в модуле auth

## 1. Общие понятия

| Понятие | Что это | Где в коде |
|---------|---------|-----------|
| **Access-токен** | Короткий JWT, даёт доступ к защищённым роутам | `security.create_access_token` |
| **Refresh-токен** | Долгая случайная строка, нужна только для получения нового access | `refresh_service` |
| **Cookie** | HttpOnly-cookie, в которой токен «едет» к браузеру | `security.COOKIE_NAME` / `REFRESH_COOKIE_NAME` |
| **Payload** | Полезная нагрузка JWT (кто, до какого времени) | поле `sub`, `exp` |
| **Ротация** | Отзыв старого refresh и выдача нового | `routers/auth.py` → `/refresh` |

Главное отличие от «классического» подхода с заголовком `Authorization`:
токены кладутся в **HttpOnly-cookie**, а не возвращаются в JSON. JS не может
прочитать такую cookie — это защита от XSS.

## 2. Два токена — в чём разница

| | Access-токен | Refresh-токен |
|---|--------------|---------------|
| Тип | JWT (подписанный) | случайная строка |
| Формат | `header.payload.signature` | `secrets.token_urlsafe(32)` (~43 символа) |
| Хранится в БД | **нет** (проверяется по подписи) | **да**, но только хэш (sha256) |
| Время жизни | минуты (`JWT_EXPIRE_MINUTES`) | дни (`REFRESH_TOKEN_EXPIRE_DAYS`) |
| Зачем | авторизовать запрос | получить новый access без ввода пароля |
| Кто проверяет | `jwt.decode` | `refresh_service.verify_refresh_token` |
| Cookie | `access_token` | `refresh_token` |

## 3. Настройки (передаются в `configure_jwt`)

| Переменная `.env` | Дефолт | Что делает |
|-------------------|--------|-----------|
| `SECRET_KEY` | — | ключ подписи JWT |
| `JWT_ALGORITHM` | `HS256` | алгоритм подписи (HMAC+SHA256) |
| `JWT_EXPIRE_MINUTES` | `60` | срок жизни access-токена (минут) |
| `REFRESH_TOKEN_EXPIRE_DAYS` | `7` | срок жизни refresh-токена (дней) |
| `COOKIE_SECURE` | `False` | `secure`-флаг cookie (в проде → `True`) |

Настройки попадают в модуль через `init_app()` → `security.configure_jwt(...)`.
До этого все слоты (`SECRET_KEY`, `ALGORITHM` и т.д.) равны `None` — модуль
не знает `SECRET_KEY` чужого проекта, его передаёт корень.

## 4. Схема входа (`POST /auth/login`)

```
клиент (form-data: username, password)
        │
        ▼
routers/auth.py :: login
        │  @limiter.limit(get_login_limit)   ← rate-limit на вход
        ▼
auth_service.authenticate(db, login, password)
        │
        ├─ найден по username/email, auth_method='local'  → check_password (bcrypt)
        ├─ найден по username/email, auth_method='ldap'   → ldap_service.authenticate_ldap
        └─ не найден → пробуем LDAP (вдруг новый пользователь)
        │
        ▼
user (или raise InvalidCredentials, если не прошёл)
        │
        ├─ 1) access  = security.create_access_token({"sub": user.username})
        │        → set_cookie("access_token",  httponly=True, samesite="lax", ...)
        │
        └─ 2) refresh = refresh_service.create_refresh_token(db, user.id, days)
                 → set_cookie("refresh_token", httponly=True, samesite="lax", ...)
        │
        ▼
{"message": "Вход выполнен"}     ← токены НЕ в JSON, а в cookie
```

### `login` может быть одним из трёх

| Что вводит пользователь | Как ищется |
|--------------------------|-----------|
| `username` | `User.username == login` |
| `email` | `User.email == login` |
| `UPN` (`ivanov@domain`) | для LDAP — через `authenticate_ldap` |

Для LDAP-пользователя важно: в `authenticate_ldap` передаётся `user.username`
(не `login`), потому что `login` мог быть email, а LDAP работает по
`sAMAccountName`.

## 5. Формат JWT (access-токен)

```jsonc
// payload (полезная нагрузка) — то, что кладём при создании
{
  "sub": "admin",        // username пользователя
  "exp": 1730000000      // срок годности (добавляется автоматически)
}
```

- `sub` (subject) — здесь хранится `username`.
- `exp` — подставляется в `create_access_token` автоматически.
- Токен подписывается `SECRET_KEY` алгоритмом `ALGORITHM`.
- Проверка — `jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])`: проверяет
  подпись и срок; при любой ошибке бросает `JWTError`.

## 6. Хранение refresh-токена (только хэш!)

```
refresh_service.generate_refresh_token()   →  секретный токен (клиенту)
refresh_service.hash_token(token)           →  sha256 → 64 hex-символа (в БД)
```

| Операция | Что в БД | Что у клиента |
|----------|----------|---------------|
| создание | `token_hash` | сам токен |
| проверка | ищем по `hash_token(token)` | — |
| отзыв | `revoked=True`, `revoked_at=...` | — |

Модель `RefreshToken` (`refresh_tokens`): `user_id`, `token_hash` (unique),
`expires_at`, `revoked`, `revoked_at`.

Почему хэш: если БД утечёт — злоумышленник получит только хэши, а не рабочие
токены.

## 7. Эндпоинты аутентификации (префикс `/auth`)

| URL | Метод | Что делает | Ответ |
|-----|-------|-----------|-------|
| `/auth/login` | POST | вход (form-data) → ставит 2 cookie | `{"message": "Вход выполнен"}` |
| `/auth/refresh` | POST | ротация токенов по refresh | `{"message": "Токены обновлены"}` |
| `/auth/logout` | POST | отзыв refresh + удаление cookie | `{"message": "Выход выполнен"}` |
| `/auth/me` | GET | профиль + `permissions` + `is_admin` | `MeRead` |

## 8. Ротация refresh-токена (`POST /auth/refresh`)

```
cookie refresh_token
        │
        ▼
verify_refresh_token(db, token)  →  user_id | None
        │   (нет в БД / revoked / истёк → None)
        ▼
user_id → db.get(User, user_id)
        │
        ├─ 1) revoke_refresh_token(старый)      ← старый больше не сработает
        ├─ 2) create_refresh_token(новый)       ← новый refresh
        └─ 3) create_access_token(новый)        ← новый access
        │
        ▼
set_cookie(access_token, refresh_token)   →  {"message": "Токены обновлены"}
```

Ротация (а не просто продление) — стандартная защита: если refresh-токен
украли, старый станет бесполезным после первого же обновления.

## 9. Выход (`POST /auth/logout`)

```
cookie refresh_token
        │
        ▼
revoke_refresh_token(db, token)   ← revoked=True (только если cookie есть)
        │
        ├─ delete_cookie("access_token")
        └─ delete_cookie("refresh_token")
        │
        ▼
{"message": "Выход выполнен"}
```

Access-токен при этом физически не «убивается» (он JWT, проверить отзыв
невозможно без stateful-хранилища) — он просто удаляется из cookie у клиента
и «протухнет» сам через `JWT_EXPIRE_MINUTES`. Надёжно блокируется именно
refresh.

## 10. Цепочка зависимостей авторизации

```
get_current_user        ← читает cookie → decode JWT → User из БД (с groups)
        │
        ▼
get_current_active_user ← проверяет is_active (иначе InactiveUser)
        │
        ▼
require_route_permission (auth/rbac.py) ← право по сматченному маршруту
                                          (админ — всегда; иначе Forbidden)
```

| Зависимость | Что проверяет | Ошибка при провале |
|-------------|---------------|--------------------|
| `get_current_user` | есть cookie, подпись верна, юзер в БД | `Unauthorized` (401) |
| `get_current_active_user` | `user.is_active == True` | `InactiveUser` (400) |
| `require_route_permission` | право пользователя на сматченный маршрут (админ — всегда) | `Forbidden` (403) |

Роутер модуля создаётся через `protected_router` (`auth/rbac.py`) — проверка
`require_route_permission` встроена во все его эндпоинты; публичные помечаются
`@public_endpoint` (см. `docs/permissions.md`). Ролевые утилиты
(`admin_required`, `require_role`, `require_any_role`) удалены.

`get_current_user` грузит роли и группы пользователя сразу
(`.options(selectinload(User.roles), selectinload(User.groups))`), чтобы
`is_admin()` / `has_permission()` не делали ленивых запросов. Роли назначены
пользователю напрямую (`user_roles`) и являются источником прав; группы —
оргструктура (прав не дают).

> Роль администратора определяется константой `ADMIN_ROLE_NAME` (`auth/constants.py`),
> роль по умолчанию для новых пользователей — `DEFAULT_ROLE_NAME` (`user`).
> Не переименовывать роль `admin`/роль `user`/логин `admin` на существующей БД —
> см. `docs/tech-debt.md`.

## 11. Cookie-флаги

| Флаг | Значение | Зачем |
|------|----------|-------|
| `httponly=True` | JS не читает cookie | защита от XSS |
| `samesite="lax"` | cookie не шлётся с чужих сайтов | защита от CSRF |
| `secure` | из `COOKIE_SECURE` | только по HTTPS (в проде `True`) |
| `max_age` | `минуты*60` / `дни*86400` | срок жизни cookie = сроку токена |

## 12. Ошибки аутентификации

| Класс | `code` | HTTP | Когда |
|-------|--------|------|-------|
| `InvalidCredentials` | `invalid_credentials` | 401 | неверный логин/пароль при входе |
| `Unauthorized` | `unauthorized` | 401 | нет/неверный токен в cookie |
| `InactiveUser` | `inactive_user` | 400 | пользователь заблокирован (`is_active=False`) |
| `Forbidden` | `forbidden` | 403 | нет роли `admin` |

## 13. Главные правила

1. Токены — **только в HttpOnly-cookie**, не в JSON-ответе и не в `Authorization`.
2. Access — короткий JWT (`sub` = username); refresh — длинная строка, в БД **только хэш**.
3. Refresh проверяется по трём условиям: существует / не `revoked` / не истёк.
4. `/refresh` делает **ротацию** (старый отзывается, выдаётся новый).
5. `logout` надёжно блокирует только refresh; access просто удаляется из cookie.
6. Проверку роли/активности навешивай через цепочку зависимостей, не вручную.
7. `COOKIE_SECURE=True` обязателен в продакшене (HTTPS).
8. Секреты (`SECRET_KEY`, `ENCRYPTION_KEY`) передаёт корень через `init_app` — модуль их не хранит.

