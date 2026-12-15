# ═══════════════════════════════════════════════════════════════
# auth/middleware/permissions.py
# ═══════════════════════════════════════════════════════════════
"""
Middleware проверки прав доступа (RBAC).

На каждый запрос находит permission по (method, path). Если эндпоинт
есть в RBAC — проверяет аутентификацию (токен) и право у ролей пользователя.
"""
import logging

from fastapi import Request
from fastapi.responses import JSONResponse
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from ..models import User, Permission, Group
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
    """Объединить права ВСЕХ ролей пользователя через его группы."""
    perms = set()
    for group in user.groups:
        for role in group.roles:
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

    async def _respond(self, scope, receive, send, status_code: int, type_: str, code: str, detail: str):
        """Отправить JSON-ответ ошибки (401/403)."""
        response = JSONResponse(status_code=status_code, content={
            "detail": detail,
            "type": type_,
            "code": code,
        })
        await response(scope, receive, send)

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

            # ── 2. Эндпоинт не в RBAC (EXCLUDED/не отслеживается) → открыт ──
            if permission is None:
                await self.app(scope, receive, send)
                return

            # ── 3. Эндпоинт в RBAC → обязателен токен ──
            username = _username_from_request(request)
            if username is None:
                logger.warning("Нет токена: %s %s", method, path)
                await self._respond(scope, receive, send, 401, "Unauthorized", "unauthorized",
                                    "Не удалось проверить учетные данные")
                return

            # ── 4. Токен есть, но пользователь не найден в БД → 401 ──
            ures = await db.execute(
                select(User)
                .where(User.username == username)
                .options(selectinload(User.groups).selectinload(Group.roles))
            )
            user = ures.scalar_one_or_none()

            if user is None:
                logger.warning("Токен валиден, но пользователь '%s' не найден", username)
                await self._respond(scope, receive, send, 401, "Unauthorized", "unauthorized",
                                    "Не удалось проверить учетные данные")
                return

            # ── 5. admin — всегда можно ──
            if user.is_admin():
                await self.app(scope, receive, send)
                return

            # ── 6. Проверить право ──
            if permission.name not in _user_permissions(user):
                logger.warning("Доступ запрещён: %s %s (право %s)", method, path, permission.name)
                await self._respond(scope, receive, send, 403, "Forbidden", "forbidden",
                                    "Недостаточно прав")
                return

        await self.app(scope, receive, send)
