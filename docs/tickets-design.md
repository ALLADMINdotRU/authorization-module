# Модуль «Заявки» (`tickets`) — дизайн и согласованные решения

> **Статус:** Шаг 0 (generic-доработки `auth`) выполнен; код модуля `tickets` ещё не начат.
> **Назначение файла:** единая точка «что уже решили» по модулю заявок, чтобы
> продолжать работу в новых сессиях (прочитать этот файл + `code-style.md`).
> **Связанные документы:** `code-style.md`, `api-style.md`, `permissions.md`,
> `authentication.md`, `users-api.md`, `groups-api.md`.
> **Код приложения:** `authorization-module-app/` (FastAPI + async SQLAlchemy).

---

## 1. Главные договорённости

- **Архитектура:** модульный монолит — один FastAPI-процесс, одна БД.
  Модуль заявок — отдельный пакет `tickets/` рядом с `auth/`, подключается в
  `main.py` через `include_router`.
- **`auth` остаётся переносимым модулем:** он ничего не знает про `tickets`.
  Все доработки в `auth` ради тикетов — только универсальные (полезные любому
  модулю), без тикет-специфики.
- **Имя модуля:** `tickets`, префикс URL — `/tickets`.
- **Права:** через автопоиск эндпоинтов (`sync_permissions(db, app)`), namespace
  `tickets`. Из-за конвенции `namespace.resource.action` права будут вида
  `tickets.tickets.view/create/edit/delete/...` (namespace `tickets`,
  resource `tickets`). Если повтор не устроит — поправить generic-логику
  в `auth` (затронет формат имён прав, нужно осознанно).
- **Время:** везде UTC, `DateTime(timezone=True)` (как в `auth`).
- **Ошибки:** единый формат `{detail, type, code}` + HTTP-статус (`AuthError`
  или свой базовый `TicketError` с тем же обработчиком — решить при старте).

---

## 2. Границы модулей (`auth` ↔ `tickets`)

Правила:

1. `auth` **не импортирует** ничего из `tickets`; в моделях/роутерах `auth` нет
   таблиц и полей заявок.
2. `tickets` использует только публичный API `auth`:
   - зависимости: `auth.security.get_current_active_user`,
     `auth.security.require_permission(...)` (при необходимости);
   - роутер: `auth.rbac.protected_router`, `auth.rbac.public_endpoint`;
   - сессия БД: `get_db`;
   - модель `User` — для `FK users.id` и типизации `current_user`;
   - при необходимости — `Group` / `user_groups` (видимость по отделам).
3. Права тикетов — только через `permissions`/`Role.permissions` (никаких
   хардкодов ролей в бизнес-логике). Проверка в коде — `user.has_permission(...)`;
   аксиома: администратор имеет любое право по умолчанию (`User.has_permission`
   возвращает `True` при `is_admin()`), `Role.permissions` у роли admin не
   заполняется, фронт ориентируется на `is_admin` из `/auth/me`.
   Роли назначаются пользователю напрямую (`user_roles`, ролей может быть
   несколько; default-роль `user`, встроенный админ — роль `admin`). Группы —
   оргструктура/отделы, прав не дают; встроенная группа `users` — все новые
   пользователи (без ролей).
4. Доступ к эндпоинтам тикетов — **только через права**: роутер модуля
   создаётся через `protected_router(prefix="/tickets")` (проверка
   `require_route_permission` встроена), на эндпоинтах —
   `Depends(get_current_active_user)` там, где нужен `current_user`.
   Ролевые проверки (`admin_required`, `require_role`) не используются —
   они удалены из `auth`.
5. Изменения в `auth` для тикетов — только из раздела 10 («Обязательные
   доработки auth»), они универсальны и не ломают переносимость.

---

## 3. Структура пакета и подключение

```
authorization-module-app/
├── auth/                  # без изменений по сути + generic-доработки (раздел 10)
├── tickets/               # новый модуль (зеркально auth/)
│   ├── __init__.py        # TicketsModule (паттерн «расширение», как AuthModule)
│   ├── constants.py       # MODULE_NAME = "tickets", статусы, приоритеты, лимиты
│   ├── models.py          # Ticket, TicketWatcher (table), TicketMessage, TicketAttachment
│   ├── schemas.py         # TicketCreate/Read/Update, MessageRead, AttachmentRead, Page
│   ├── exceptions.py      # TicketNotFound, TicketInvalidStatusTransition, ...
│   ├── services/
│   │   ├── ticket_service.py
│   │   ├── message_service.py      # комментарии + системные события таймлайна
│   │   └── attachment_service.py   # файлы на диске + метаданные в БД
│   └── routers/
│       └── tickets.py     # эндпоинты заявок (роутер модуля — protected_router)
└── main.py                # подключаем оба модуля
```

Роутер модуля создаётся через `protected_router` — проверка прав встроена:

```python
# tickets/__init__.py
from auth.rbac import protected_router

class TicketsModule:
    def __init__(self):
        self.router = protected_router(prefix="/tickets")
```

Подключение в `main.py`:

```python
from tickets import TicketsModule

tickets_module = TicketsModule()
tickets_module.init_app(fastapi_app, settings=settings, get_db=get_db)
fastapi_app.include_router(tickets_module.router)
```

`on_startup` уже вызывает `sync_permissions(db, fastapi_app)` — эндпоинты
`/tickets/...` попадут в таблицу `permissions` автоматически, админ раздаст
права ролям в существующей форме роли.

Alembic: в `alembic/env.py` добавить метаданные моделей тикетов
(`target_metadata = [AuthBase.metadata, TicketsBase.metadata]` или общий `Base` —
решить при старте) + новая миграция.

## 4. Модель данных

### `tickets` — заявка

| Поле | Тип / дефолт | Кто задаёт | Примечание |
|------|--------------|------------|------------|
| `id` | int PK | БД | |
| `number` | str(50), unique, NULL | сервер | Заложено сразу; в перспективе — маска из админки. На старте — дефолтная генерация `T-000001` или NULL (открытый вопрос) |
| `title` | str(200), NOT NULL | клиент | Тема заявки |
| `description` | Text, NULL | клиент | Поле есть, заполнять необязательно |
| `status` | str(20), default `new` | воркфлоу | см. раздел 5 |
| `priority` | str(20), default `normal` | клиент | `low/normal/high/critical` |
| `author_id` | int FK `users.id`, NOT NULL | **сервер** (`current_user`) | Заказчик; клиент не присылает |
| `assignee_id` | int FK `users.id`, NULL | назначение | Исполнитель — кто делает заявку сейчас |
| `group_id` | int FK `groups.id`, NULL | назначение | Отдел/группа-исполнитель (для видимости/очереди) |
| `desired_due_at` | DateTime(timezone), NULL | клиент | Желаемый срок; `00:00` → `23:59:59` той же даты |
| `closed_at` | DateTime(timezone), NULL | сервер | При переходе в `closed` |



Приоритеты:

| Код | Подпись |
|-----|---------|
| `low` | Низкая |
| `normal` | Нормальная |
| `high` | Высокая |
| `critical` | Критичная |

### `ticket_watchers` — наблюдатели (many-to-many)

```
ticket_id  FK tickets.id  PK
user_id    FK users.id    PK
```

Наблюдателей может быть несколько. Менять могут: автор, админ, исполнитель.
Каждое изменение логируется системным событием (`watchers_changed`).

### `ticket_messages` — единый таймлайн (комментарии + системные события)

| Поле | Тип | Примечание |
|------|-----|-----------|
| `id` | int PK | |
| `ticket_id` | int FK `tickets.id` (cascade), NOT NULL, index | |
| `author_id` | int FK `users.id`, NOT NULL | Автор комментария или инициатор события |
| `is_system` | bool, default `false` | `true` = системное событие таймлайна |
| `event` | str(30), NULL | Для системных: код события (см. раздел 6) |
| `text` | Text, NULL | Текст пользовательского комментария |
| `meta` | JSON, NULL | Для системных: `{"field": "...", "old": "...", "new": "..."}` и т.п. |
| `created_at` | DateTime(timezone), default `utc_now()` | |
| `edited_at` | DateTime(timezone), NULL | Когда отредактирован (только пользовательские) |

Правила:
- системные записи (`is_system=true`) нельзя редактировать/удалять через API;
- пользовательские комментарии: редактировать/удалять может **только автор или
  админ**;
- комментарий может быть: только текст, только файл, текст + файл;
- комментировать можно и `closed`-заявку;
- лента отдаётся одной выборкой по `ticket_id` (сортировка `created_at, id`),
  с возможностью фильтра `is_system`.

### `ticket_attachments` — вложения (к заявке или к комментарию)

| Поле | Тип | Примечание |
|------|-----|-----------|
| `id` | int PK | |
| `ticket_id` | int FK `tickets.id` (cascade), NULL | Файл заявки |
| `message_id` | int FK `ticket_messages.id` (cascade), NULL | Файл комментария |
| `uploaded_by` | int FK `users.id`, NOT NULL | Кто загрузил |
| `original_filename` | str(255) | Исходное имя (для отдачи) |
| `stored_name` | str(255), unique | Сгенерированное имя на диске (uuid) |
| `content_type` | str(100) | MIME |
| `size_bytes` | int | Размер |
| `created_at` | DateTime(timezone), default `utc_now()` | |

- Constraint: `ticket_id IS NOT NULL OR message_id IS NOT NULL`.
- Файлы на диске (`uploads/tickets/...`), в БД только метаданные (по аналогии
  с `photo_service`); имя на диске генерируем (uuid), исходное имя клиента в
  путь не подставляем (защита от path traversal).
- Типы файлов: пока любые. Лимит размера: **100 МБ на файл**.
- Количество файлов не ограничиваем.
- Прикреплять/удалять файлы может любой, кто видит заявку.
- Настройки (лимиты, типы, маска номера) — позже в админке (раздел 9).

---

## 5. Статусы и переходы

| Код | Подпись | Когда |
|-----|---------|-------|
| `new` | Новая | создана заказчиком |
| `assigned` | Назначена | заказчик/админ назначил исполнителя и/или отдел, исполнитель ещё не взял |
| `in_progress` | В работе | исполнитель взял в работу / в доработку |
| `on_review` | На проверке | исполнитель завершил |
| `returned` | Возвращена на доработку | заказчик вернул на доработку |
| `closed` | Закрыта | заказчик (или админ) принял работу |

Схема:

```
new ──(заказчик/админ: назначил исполнителя/отдел)──► assigned
 │                                                         │
 │ (любой: взял в работу, assignee = self)                 │ (исполнитель: взял)
 ▼                                                         ▼
in_progress ◄──(исполнитель: взял в доработку)── returned
 │       ▲                                          ▲
 │       └──────────────────────────────────────────┘
 │ (исполнитель: на проверку)
 ▼
on_review ──(заказчик/админ: вернуть на доработку)──► returned
 │
 └────────(заказчик/админ: закрыть)──────────────────► closed
```

Роли/правила:
- **Заказчик** = `author_id`.
- `on_review → closed` и `on_review → returned` делает автор **или админ**.
- **Админ** может выполнять любой допустимый переход «по цепочке» (граф
  переходов не нарушается: например `new → closed` нельзя).
- **Заявку может взять любой** (уточнить ограничения для `assigned` — см.
  открытые вопросы).
- Возврат на доработку / закрытие: нужен ли обязательный комментарий-причина
  (см. открытые вопросы).
- Заявка может быть назначена на исполнителя (`assignee_id`) и/или отдел
  (`group_id`) — см. открытые вопросы по видимости.

---

## 6. Таймлайн: события и правила логирования

В историю (`ticket_messages`, `is_system=true`) логируем изменения заявки:
- `created`
- `status_changed`
- `priority_changed`
- `title_changed`
- `description_changed`
- `due_changed`
- `assignee_changed`
- `group_changed`
- `watchers_changed`
- `attachment_added`, `attachment_deleted`
- `comment_edited`, `comment_deleted`

Добавление пользовательского комментария отдельным системным событием **не
дублируем** (он сам появляется в ленте). Редактирование/удаление комментария
логируем системным событием.

---

## 7. Видимость заявок (черновик — требует финализации)

Предварительная модель: доступ к заявке имеет пользователь с правом
`tickets.tickets.view`, если выполняется одно из условий:
1. он админ (`is_admin()`);
2. он автор (`author_id`);
3. он исполнитель (`assignee_id`);
4. он наблюдатель (`ticket_watchers`);
5. он состоит в группе/отделе `group_id` (группа-исполнитель).

Открытые вопросы по видимости см. раздел 12.

---

## 8. Права и эндпоинты (черновик)

Права формируются автоматически из путей (`namespace.resource.action`).
Каталог `permissions` синхронизируется при старте (`sync_permissions`:
добавляет новые эндпоинты, обновляет изменившиеся, удаляет устаревшие;
уникальность `(method, path)` на уровне БД), имена прав роли валидируются
по каталогу (`unknown_permission` → 400) — см. `docs/permissions.md`.

Ожидаемые имена (resource = `tickets`, namespace = `tickets`):
- `tickets.tickets.view` — список/просмотр;
- `tickets.tickets.create` — создание;
- `tickets.tickets.edit` — редактирование карточки;
- `tickets.tickets.delete` — удаление;
- `tickets.tickets.take` — взять в работу (`POST /tickets/{id}/take`);
- `tickets.tickets.status` — смена статуса (`POST /tickets/{id}/status`);
- `tickets.tickets.comments` — комментарии;
- `tickets.tickets.attachments` — вложения;
- и т.п. по фактическим путям.

Черновик эндпоинтов (будет уточнён):

| Метод | Путь | Назначение |
|-------|------|-----------|
| GET | `/tickets` | список (пагинация, фильтры, видимость) |
| POST | `/tickets` | создать заявку |
| GET | `/tickets/{id}` | карточка |
| PATCH | `/tickets/{id}` | изменить карточку |
| DELETE | `/tickets/{id}` | удалить/закрыть (уточнить) |
| POST | `/tickets/{id}/take` | взять в работу |
| POST | `/tickets/{id}/status` | сменить статус (переход по графу) |
| GET | `/tickets/{id}/messages` | лента (комментарии + системные события) |
| POST | `/tickets/{id}/messages` | комментарий (текст и/или файлы) |
| PATCH | `/tickets/{id}/messages/{message_id}` | редактировать свой комментарий / админ |
| DELETE | `/tickets/{id}/messages/{message_id}` | удалить свой комментарий / админ |
| POST | `/tickets/{id}/attachments` | загрузить файл к заявке |
| DELETE | `/tickets/{id}/attachments/{attachment_id}` | удалить файл заявки |

Примечание: у путей с `{id}` имена path-параметров лучше приводить к единому
виду с учётом фикса в `auth` (см. раздел 10).

Ответы — Pydantic-схемы + `response_model`, ошибки — через `AuthError`-подобные
исключения (`TicketNotFound`, `TicketInvalidStatusTransition`,
`TicketAccessDenied` и т.п.).

---

## 9. Настройки через админку (на будущее)

Позже сделать админку настроек модуля заявок:
- максимальный размер файла (сейчас 100 МБ — значение по умолчанию);
- разрешённые типы файлов (сейчас любые);
- маска/префикс номера заявки (`number`);
- прочие параметры.

Хранить, например, в таблице настроек модуля (`ticket_settings`, key/value или
одна строка) + права `tickets.settings.view/edit`. Пока — константы/настройки
приложения.

---

## 10. Обязательные generic-доработки `auth` (шаг 0)

Нужны до того, как `tickets` начнёт опираться на права.

**Выполнено (Шаг 0, вариант — route-aware dependency):**

1. **`PermissionsMiddleware` удалён.** Проверка прав переехала в зависимость
   `require_route_permission` (`auth/rbac.py`), встроенную в роутер модуля
   через `protected_router` (`AuthModule.router = protected_router(prefix="/auth")`).
   После роутинга берётся эффективный маршрут (`route.path_format`, с
   префиксами) и имя права вычисляется тем же `classify_path`, что и при
   автопоиске. Проблема `{id}` vs `{user_id}` и любые типы id исчезают;
   проверка fail-closed (эндпоинт защищён, пока не помечен `@public_endpoint`).
2. **Публичные эндпоинты — декоратор `@public_endpoint`**
   (`auth/permissions.py`, реэкспорт в `auth/rbac.py`): не попадают в каталог
   `permissions` и не проверяются RBAC. `EXCLUDED_PATHS` — только корневые
   служебные пути (`/`, `/health`, `/docs`...). `collect_endpoints` обходит
   эффективные маршруты (`_iter_effective_routes`), а не `app.openapi()`.
3. **Ролевые утилиты удалены из `auth/security.py`** (`admin_required`,
   `require_role`, `require_any_role`) — доступ только по правам (админ
   проходит всегда по аксиоме `User.has_permission`). Осталась точечная
   `require_permission(...)`.
4. Дублирование прав ушло вместе с middleware; `get_current_user` кэширует
   пользователя в `request.state` (один запрос к БД на запрос).
5. **Роли переехали на пользователя (`user_roles`):** таблица `group_roles`
   удалена, группы стали оргструктурой (без ролей). Роли назначаются напрямую:
   `GET/PUT /users/{id}/roles`, `GET/PUT /roles/{id}/users`; роли `admin`/`user`
   защищены от переименования/удаления, нельзя снять `admin` с последнего
   активного админа. Новый пользователь получает роль `user` и группу `users`.
   Каталог `permissions`: уникальность `(method, path)`, `sync_permissions`
   добавляет/обновляет/удаляет устаревшие строки; имена прав роли валидируются
   по каталогу (`unknown_permission`).

Подробности — в `docs/permissions.md`, `docs/tech-debt.md`.

---

## 11. Этапы реализации

- **Шаг 0:** generic-доработки `auth` (раздел 10) — **выполнено**
  (см. `docs/permissions.md`, `docs/authentication.md`, `docs/tech-debt.md`).
- **Шаг 1:** каркас `tickets/` + модели + Alembic-миграция + CRUD заявки +
  автоправа + базовая видимость + номер заявки (по договорённости).
- **Шаг 2:** таймлайн `ticket_messages` (комментарии + системные события),
  вложения (`ticket_attachments`), загрузка/удаление файлов.
- **Шаг 3:** воркфлоу статусов (переходы, исполнитель, отдел, наблюдатели),
  фильтры/списки, уведомления (по потребности).
- **Позже:** админка настроек (лимиты, типы, маска номера), нумерация по маске,
  уведомления, отчёты.

---

## 12. Открытые вопросы (закрыть до/в начале кода)

**Видимость и отделы:**
1. «Отдел» = существующая `Group` из `auth` (например «Отдел продаж»), или
   нужна отдельная сущность «отдел» со своей иерархией?
2. Заявка может быть назначена на исполнителя (`assignee_id`), на отдел
   (`group_id`), или и на то, и на другое одновременно?
3. Видят ли заявку коллеги автора (участники группы автора)? Или только:
   админ, автор, исполнитель, наблюдатели, группа-исполнитель?
4. Заявка без исполнителя и без отдела (`new`) — видна всем с правом `view`
   (общая очередь) или только автору + админу?
5. Кто и как «берёт» заявку:
   - свободно ли берётся любая заявка (даже назначенная на другого/другой отдел);
   - или только `new` и заявки, назначенные на отдел пользователя?
6. При взятии из очереди отдела: `group_id` сохраняем, `assignee_id = current_user`;
   статус `assigned` (на отдел) остаётся `assigned`, пока кто-то не возьмёт?
7. Кто может менять `group_id` (автор/админ)? При назначении отдела статус
   `new → assigned`?

**Воркфлоу/статусы:**
8. Возврат `on_review → returned` (и закрытие) — нужен ли обязательный
   комментарий-причина?
9. Подтвердить код/подпись статуса возврата: `returned` = «Возвращена на
   доработку» (или «Доработать»)?

**Прочее:**
10. Номер заявки: генерировать сразу по дефолтной маске `T-000001` (потом
    заменить маской из админки) или пока `number = NULL`?
11. Точные имена/структура эндпоинтов комментариев и вложений (раздел 8):
    `/messages` или `/comments`; отдельные пути для вложений комментария.
12. Удаление вложений: «может любой» = любой, кто видит заявку? (предполагаем
    да — подтвердить).
13. Удаление самой заявки: нужно ли (мягкое/жёсткое), кто может, что с
    таймлайном/вложениями?

