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

from sqlalchemy import select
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

# Публичные/служебные эндпоинты — НЕ попадают в права
EXCLUDED_PATHS = {
    "/", "/health", "/docs", "/openapi.json", "/redoc",
    f"/{MODULE_NAME}/login",
    f"/{MODULE_NAME}/refresh",
    f"/{MODULE_NAME}/logout",
    f"/{MODULE_NAME}/me",
}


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


def collect_endpoints(app) -> list[dict]:
    """
    Собрать эндпоинты из OpenAPI-схемы приложения.

    Используем app.openapi(), т.к. он возвращает ПОЛНЫЕ пути всех
    эндпоинтов (включая вложенные роутеры из include_router).

    Args:
        app: экземпляр FastAPI

    Returns:
        list[dict] — список эндпоинтов (namespace, resource, action, method, path)
    """
    endpoints = []
    schema = app.openapi()

    for path, methods in schema.get("paths", {}).items():
        if path in EXCLUDED_PATHS or path.startswith("/docs"):
            continue

        for method, _ in methods.items():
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
    Синхронизировать таблицу permissions с эндпоинтами приложения.

    Добавляет НОВЫЕ эндпоинты (которых ещё нет в БД). Существующие
    НЕ трогаем — чтобы не перезатереть флаг protected, выставленный админом.

    Args:
        db: сессия БД
        app: экземпляр FastAPI
    """
    endpoints = collect_endpoints(app)

    # Загружаем существующие (method, path) для быстрой проверки
    result = await db.execute(select(Permission.method, Permission.path))
    existing = {(m, p) for m, p in result.all()}

    added = 0
    for ep in endpoints:
        key = (ep["method"], ep["path"])
        if key in existing:
            continue   # уже есть — пропускаем

        db.add(Permission(
            namespace=ep["namespace"],
            resource=ep["resource"],
            action=ep["action"],
            method=ep["method"],
            path=ep["path"],
            protected=True,     # по умолчанию ЗАКРЫТ — доступ только админу
            is_builtin=False,
        ))
        added += 1

    if added:
        await db.commit()
        logger.info("Добавлено эндпоинтов в permissions: %d", added)


def get_user_permissions(user: User) -> list[str]:
    """
    Объединить права ВСЕХ ролей пользователя в отсортированный список.

    Args:
        user: пользователь (с загруженными ролями)

    Returns:
        list[str] — например ["auth.roles.view", "auth.users.view"]
    """
    perms = set()
    for role in user.roles:
        perms.update(role.permissions or [])
    return sorted(perms)
