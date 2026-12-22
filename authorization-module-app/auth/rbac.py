# ═══════════════════════════════════════════════════════════════
# auth/rbac.py
# ═══════════════════════════════════════════════════════════════
"""
Проверка прав доступа по сматченному маршруту (route-aware RBAC).

Зачем так, а не middleware:
- FastAPI уже сам нашёл маршрут запроса — не нужно угадывать шаблон
  по сырому URL (никаких {id} vs {user_id});
- имя права вычисляется из шаблона маршрута тем же classify_path,
  что и при автопоиске (sync_permissions) — имена всегда совпадают;
- проверка fail-closed: любой эндпоинт модуля защищён, пока явно
  не помечен декоратором @public_endpoint.

Использование (роутер модуля создаётся через protected_router — защита
встроена, забыть её невозможно):

    router = protected_router(prefix="/tickets")

    @router.post("/...")
    @public_endpoint        # если эндпоинт должен быть публичным
    async def login(...):
        ...
"""

import logging

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from .deps import get_db
from .exceptions import Forbidden
from .permissions import build_permission_name, is_public_endpoint, public_endpoint  # noqa: F401 (реэкспорт для роутеров)
from .security import get_current_active_user, get_current_user

logger = logging.getLogger(__name__)


# ═══════════════════════════════════════════════════════════════
# КОНСТРУКТОР ЗАЩИЩЁННОГО РОУТЕРА МОДУЛЯ
# ═══════════════════════════════════════════════════════════════
def protected_router(
    prefix: str = "",
    tags: list[str] | None = None,
    **kwargs,
) -> APIRouter:
    """
    Создать APIRouter модуля со встроенной проверкой прав.

    Зачем: если модуль создаст обычный APIRouter и забудет про
    dependencies=[Depends(require_route_permission)], все его эндпоинты
    окажутся без проверки прав. protected_router этого не позволит.

    Публичные эндпоинты помечаются @public_endpoint — они пропускаются
    проверкой (и не попадают в каталог permissions).

    Args:
        prefix: префикс путей модуля (например "/tickets")
        tags: теги OpenAPI
        **kwargs: прочие аргументы APIRouter (например dependencies=[...] —
            добавятся к встроенной проверке)

    Returns:
        APIRouter с зависимостью require_route_permission
    """
    extra_dependencies = list(kwargs.pop("dependencies", None) or [])
    return APIRouter(
        prefix=prefix,
        tags=tags,
        dependencies=[Depends(require_route_permission), *extra_dependencies],
        **kwargs,
    )


# ═══════════════════════════════════════════════════════════════
# ПОЛУЧЕНИЕ ЭФФЕКТИВНОГО МАРШРУТА (с полным путём и префиксами)
# ═══════════════════════════════════════════════════════════════
def get_effective_route(request: Request):
    """
    Вернуть объект маршрута с ПОЛНЫМ шаблоном пути (включая префиксы роутеров).

    В новых версиях FastAPI (0.141+) include_router не «расплющивает»
    маршруты: scope["route"] — это исходный APIRoute БЕЗ префиксов
    (например "/users/{user_id}" вместо "/auth/admin/rest/users/{user_id}").
    Полный шаблон лежит в scope["fastapi"]["effective_route_context"].

    Args:
        request: входящий HTTP-запрос

    Returns:
        объект маршрута (.path_format, .endpoint, .methods) или None
        (для старых версий FastAPI — сам APIRoute из scope["route"])
    """
    fastapi_scope = request.scope.get("fastapi")
    if isinstance(fastapi_scope, dict):
        context = fastapi_scope.get("effective_route_context")
        if context is not None:
            return context

    # Fallback: старые версии FastAPI, где пути уже с префиксами
    return request.scope.get("route")


# ═══════════════════════════════════════════════════════════════
# ЗАВИСИМОСТЬ: ПРОВЕРКА ПРАВА НА МАРШРУТ
# ═══════════════════════════════════════════════════════════════
async def require_route_permission(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> None:
    """
    Проверить право пользователя на сматченный маршрут запроса.

    Алгоритм:
        1. Берём эффективный маршрут (полный шаблон пути).
        2. Публичный эндпоинт (@public_endpoint) — не проверяем права
           (его защита, если нужна, — в собственных зависимостях).
        3. Вычисляем имя права: route.path_format + HTTP-метод.
        4. Загружаем пользователя из JWT-cookie (кэш в request.state).
        5. user.has_permission(name) — пропускаем, иначе 403.
           (Аксиома: у администратора есть любое право — см. User.has_permission.)

    Args:
        request: входящий HTTP-запрос
        db: сессия БД (та же, что и у эндпоинта — FastAPI кэширует get_db)

    Raises:
        Unauthorized: нет/неверный токен (401)
        InactiveUser: пользователь неактивен (400)
        Forbidden: нет права на эндпоинт (403)
    """
    route = get_effective_route(request)

    # ── 1. Маршрут не определён — нечего проверять ──
    if route is None:
        return

    # ── 2. Публичный эндпоинт — RBAC не применяем ──
    if is_public_endpoint(getattr(route, "endpoint", None)):
        return

    # ── 3. Имя права из шаблона маршрута и метода ──
    path_format = getattr(route, "path_format", None) or getattr(route, "path", "")
    permission_name = build_permission_name(path_format, request.method)

    # ── 4. Текущий пользователь (get_current_user кэширует в request.state) ──
    user = await get_current_active_user(await get_current_user(request, db))

    # ── 5. Проверяем право (админ имеет любое право — аксиома в User.has_permission) ──
    if not user.has_permission(permission_name):
        logger.warning(
            "Доступ запрещён: %s %s (право %s, пользователь '%s')",
            request.method, request.url.path, permission_name, user.username,
        )
        raise Forbidden(f"Недостаточно прав (требуется право {permission_name})")
