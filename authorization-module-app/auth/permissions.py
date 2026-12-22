# ═══════════════════════════════════════════════════════════════
# auth/permissions.py 
# автопоиск эндпоинтов
# ═══════════════════════════════════════════════════════════════
"""
Права доступа (RBAC): автопоиск эндпоинтов.

Здесь: сбор эндпоинтов из app.routes и сохранение их в таблицу
permissions (с определением namespace, resource, action).

Полное имя права = f"{namespace}.{resource}.{action}" (например "auth.users.edit").
"""
import logging

from fastapi.routing import APIRoute
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from .models import Permission, User
from .constants import MODULE_NAME

logger = logging.getLogger(__name__)

NAMESPACE = MODULE_NAME   # префикс прав этого модуля

# Маппинг HTTP-метода → действие
METHOD_ACTION = {
    "GET": "view",
    "POST": "create",
    "PATCH": "edit",
    "PUT": "edit",
    "DELETE": "delete",
}

# Публичные/служебные эндпоинты — НЕ попадают в права.
# Эндпоинты модулей помечаются декоратором @public_endpoint (см. ниже),
# здесь — только корневые/служебные пути, объявленные вне роутеров модулей.
EXCLUDED_PATHS = {
    "/", "/health", "/docs", "/openapi.json", "/redoc",
}

# Атрибут функции-эндпоинта: True = эндпоинт публичный (вне RBAC)
PUBLIC_ENDPOINT_ATTR = "__rbac_public__"


def public_endpoint(func):
    """
    Пометить эндпоинт как публичный (не участвует в RBAC).

    Такой эндпоинт:
    - не попадает в таблицу permissions (автопоиск его пропускает);
    - не проверяется require_route_permission.

    Важно: декоратор ставить САМЫМ ВЕРХНИМ (сразу под @router.get/post),
    чтобы флаг оказался на финальной функции-обёртке (например, после
    @limiter.limit у /login).

    Args:
        func: функция-эндпоинт

    Returns:
        та же функция с установленным флагом __rbac_public__
    """
    setattr(func, PUBLIC_ENDPOINT_ATTR, True)
    return func


def is_public_endpoint(endpoint) -> bool:
    """Проверить, помечен ли эндпоинт декоратором @public_endpoint."""
    return bool(getattr(endpoint, PUBLIC_ENDPOINT_ATTR, False))


def build_permission_name(path: str, method: str) -> str:
    """
    Полное имя права для маршрута: "namespace.resource.action".

    Единая точка формирования имени: используется и автопоиском
    (sync_permissions), и проверкой на запросе (require_route_permission),
    поэтому имена всегда совпадают.

    Args:
        path: шаблон пути маршрута (например "/auth/admin/rest/users/{user_id}")
        method: HTTP-метод ("GET", "PATCH", ...)

    Returns:
        строка права, например "auth.users.edit"
    """
    resource, action = classify_path(path, method)
    return f"{namespace_from_path(path)}.{resource}.{action}"


def classify_path(path: str, method: str) -> tuple[str, str]:
    """
    Определить (resource, action) из пути и метода.

    Путь разбирается относительно фигурных скобок:
    - до первой "{" — статическая часть, последний сегмент = resource;
    - после первой "}" — суффикс, он и есть action (если есть);
    - если суффикса нет — action берём из HTTP-метода.

    Args:
        path: путь эндпоинта
        method: HTTP-метод ("GET", "POST", ...)

    Returns:
        (resource, action)
    """
    # resource: всё до первой "{"
    static_part = path.split("{", 1)[0]
    static_segments = [s for s in static_part.split("/") if s]
    resource = static_segments[-1] if static_segments else "unknown"

    # action: суффикс после "}" или из метода
    suffix = path.split("}", 1)[1] if "}" in path else ""
    suffix_segments = [s for s in suffix.split("/") if s]

    if suffix_segments:
        action = suffix_segments[0]
    else:
        action = METHOD_ACTION.get(method.upper(), "view")

    return resource, action



def namespace_from_path(path: str) -> str:
    """
    Извлечь namespace (модуль) из первого сегмента пути.

    Args:
        path: путь эндпоинта (например "/auth/admin/rest/users")

    Returns:
        str — имя модуля ("auth", "orders", ...)
    """
    segments = [s for s in path.split("/") if s]
    return segments[0] if segments else "unknown"


def _iter_effective_routes(routes):
    """
    Пройти по ВСЕМ маршрутам приложения, включая вложенные роутеры.

    В новых версиях FastAPI (0.141+) include_router создаёт
    "ленивый" _IncludedRouter, у которого есть effective_route_contexts()
    с полными путями (с префиксами). В старых версиях маршруты
    уже расплющены в APIRoute внутри app.routes.

    Args:
        routes: последовательность маршрутов (app.routes или routes роутера)

    Yields:
        объекты маршрутов (.path_format, .endpoint, .methods)
    """
    for route in routes:
        if hasattr(route, "effective_route_contexts"):
            # FastAPI 0.141+: ленивый включённый роутер
            yield from route.effective_route_contexts()
        elif isinstance(route, APIRoute):
            yield route
        elif hasattr(route, "routes"):
            # Mount / под-приложение
            yield from _iter_effective_routes(route.routes)


def collect_endpoints(app) -> list[dict]:
    """
    Собрать эндпоинты приложения для каталога permissions.

    Обходим эффективные маршруты (с полными путями-шаблонами).
    Пропускаем:
    - публичные эндпоинты (@public_endpoint);
    - служебные корневые пути (EXCLUDED_PATHS, /docs*);
    - HEAD (Starlette добавляет его к GET автоматически).

    Args:
        app: экземпляр FastAPI

    Returns:
        list[dict] — список эндпоинтов (namespace, resource, action, method, path)
    """
    endpoints = []
    for route in _iter_effective_routes(app.routes):
        path = getattr(route, "path_format", None) or getattr(route, "path", "")
        if not path:
            continue

        # ── Публичные эндпоинты в RBAC не попадают ──
        if is_public_endpoint(getattr(route, "endpoint", None)):
            continue

        # ── Служебные пути (корень, health, docs) ──
        if path in EXCLUDED_PATHS or path.startswith("/docs"):
            continue

        for method in getattr(route, "methods", None) or []:
            if method.upper() == "HEAD":
                continue
            resource, action = classify_path(path, method)
            endpoints.append({
                "namespace": namespace_from_path(path),
                "resource": resource,
                "action": action,
                "method": method.upper(),
                "path": path,
            })
    return endpoints


async def sync_permissions(db: AsyncSession, app) -> None:
    """
    Синхронизировать каталог permissions с актуальными эндпоинтами приложения.

    Что делает:
    - добавляет новые пары (method, path);
    - обновляет namespace/resource/action у существующих (если поменялись);
    - удаляет строки, которых больше нет среди маршрутов (удалённые или
      ставшие публичными эндпоинты).

    Таблица permissions — каталог для админки (в проверке доступа на запросе
    не участвует).

    Args:
        db: сессия БД
        app: экземпляр FastAPI
    """
    endpoints = collect_endpoints(app)

    # ── 1. Загружаем существующие строки каталога по (method, path) ──
    result = await db.execute(select(Permission))
    existing = {(p.method, p.path): p for p in result.scalars().all()}

    # ── 2. Актуальные эндпоинты: добавить новые / обновить изменившиеся ──
    added = 0
    updated = 0
    seen_keys: set[tuple[str, str]] = set()

    for ep in endpoints:
        key = (ep["method"], ep["path"])
        seen_keys.add(key)

        permission = existing.get(key)
        if permission is None:
            db.add(Permission(
                namespace=ep["namespace"],
                resource=ep["resource"],
                action=ep["action"],
                method=ep["method"],
                path=ep["path"],
                is_builtin=False,
            ))
            added += 1
            continue

        # Существующая строка: обновляем вычисленные поля, если поменялись.
        # is_builtin/description не трогаем (возможные ручные метаданные).
        changed = False
        for field in ("namespace", "resource", "action"):
            if getattr(permission, field) != ep[field]:
                setattr(permission, field, ep[field])
                changed = True
        if changed:
            updated += 1

    # ── 3. Удаляем устаревшие строки (эндпоинта больше нет / стал публичным) ──
    deleted = 0
    for key, permission in existing.items():
        if key not in seen_keys:
            await db.delete(permission)
            deleted += 1

    # ── 4. Один commit на все изменения ──
    if not (added or updated or deleted):
        return

    try:
        await db.commit()
    except IntegrityError:
        # Гонка: другой процесс (воркер) успел синхронизировать таблицу раньше.
        # Откатываемся — при следующем старте синк доедет.
        await db.rollback()
        logger.warning(
            "sync_permissions: конфликт при параллельной синхронизации — изменения откатены"
        )
        return

    logger.info(
        "Синхронизация permissions: добавлено=%d, обновлено=%d, удалено=%d",
        added, updated, deleted,
    )


def get_user_permissions(user: User) -> list[str]:
    """
    Объединить права ВСЕХ ролей пользователя через его группы.

    Args:
        user: пользователь (с загруженными группами и их ролями)

    Returns:
        list[str] — например ["auth.roles.view", "auth.users.view"]
    """
    perms = set()
    for group in user.groups:
        for role in group.roles:
            perms.update(role.permissions or [])
    return sorted(perms)
