# ═══════════════════════════════════════════════════════════════
# auth/middleware/permissions.py
# ═══════════════════════════════════════════════════════════════
"""
Middleware проверки прав доступа (RBAC).

На каждый запрос находит permission по (method, path). Если эндпоинт
защищён (protected=True) — проверяет, есть ли право у ролей пользователя.
"""
import logging

from fastapi import Request
from fastapi.responses import JSONResponse
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from ..models import User, Permission
from .. import security

logger = logging.getLogger(__name__)


def _username_from_request(request: Request) -> str | None:
    """Извлечь username из JWT-токена в cookie (или None)."""
    token = request.cookies.get(security.COOKIE_NAME)
    if not token:
        return None
    try:
        payload = jwt.decode(token, security.SECRET_KEY, algorithms=[security.ALGORITHM])
        return payload.get("sub")
    except JWTError:
        return None


def _user_permissions(user: User) -> set[str]:
    """Объединить права ВСЕХ ролей пользователя в одно множество."""
    perms = set()
    for role in user.roles:
        perms.update(role.permissions or [])
    return perms


def _normalize_path(path: str) -> str:
    """
    Привести фактический путь к шаблону:
    "/auth/admin/rest/users/5" → "/auth/admin/rest/users/{id}".

    Заменяет числовые сегменты (наши id — int) на "{id}".
    """
    parts = path.split("/")
    return "/".join("{id}" if p.isdigit() else p for p in parts)


class PermissionsMiddleware:
    """
    Проверка прав доступа к эндпоинтам.

    Конфигурируется корнем (main.py): туда передаётся фабрика сессии.
    """

    def __init__(self, app, session_factory):
        self.app = app
        self.session_factory = session_factory

    async def __call__(self, scope, receive, send):
        # Пропускаем не-HTTP запросы (websocket и т.д.)
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request = Request(scope)
        method = request.method
        path = _normalize_path(request.url.path)

        async with self.session_factory() as db:
            # ── 1. Найти permission по (method, path) ──
            result = await db.execute(
                select(Permission).where(
                    Permission.method == method,
                    Permission.path == path,
                )
            )
            permission = result.scalar_one_or_none()

            # ── 2. Не защищён или не найден → открыт ──
            if not permission or not permission.protected:
                await self.app(scope, receive, send)
                return

            # ── 3. Защищён → проверить право ──
            username = _username_from_request(request)
            if username:
                ures = await db.execute(
                    select(User).where(User.username == username).options(selectinload(User.roles))
                )
                user = ures.scalar_one_or_none()

                # admin — всегда можно
                if user and not user.is_admin():
                    if permission.name not in _user_permissions(user):
                        logger.warning(
                            "Доступ запрещён: %s %s (право %s)", method, path, permission.name
                        )
                        response = JSONResponse(status_code=403, content={
                            "detail": "Недостаточно прав",
                            "type": "Forbidden",
                            "code": "forbidden",
                        })
                        await response(scope, receive, send)
                        return

        await self.app(scope, receive, send)
