# ═══════════════════════════════════════════════════════════════
# auth/security.py
# ═══════════════════════════════════════════════════════════════
"""
JWT-аутентификация (аналог Flask-Login, но на токенах).

Что здесь:

1. Определения зависимостей (get_current_user, get_current_active_user)
2. Создание JWT-токена (create_access_token)
3. Проверка токена и получение пользователя (get_current_user)
4. Проверка конкретного права (require_permission) — для особых случаев

Основная проверка прав — в auth/rbac.py (require_route_permission): она
срабатывает на каждом защищённом маршруте автоматически по имени права.
"""
import logging

from datetime import datetime, timedelta, timezone

from fastapi import Depends
from jose import JWTError, jwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload   
from fastapi import Request
from .deps import get_db
from .models import User
from .schemas import TokenData

from .exceptions import Unauthorized, InactiveUser, Forbidden

logger = logging.getLogger(__name__)   # логгер "auth.security"




# ═══════════════════════════════════════════════════════════════
# НАСТРОЙКИ JWT — придут из корня через init_app
# ═══════════════════════════════════════════════════════════════
# Это «слоты», которые корень заполнит при инициализации модуля.
# Пока они None — если использовать до init_app, будет ошибка.
SECRET_KEY = None
ALGORITHM = None
ACCESS_TOKEN_EXPIRE_MINUTES = None
COOKIE_NAME = "access_token"
COOKIE_SECURE = False 
REFRESH_COOKIE_NAME = "refresh_token"     # имя cookie для refresh-токена
REFRESH_TOKEN_EXPIRE_DAYS = None          # заполнится в configure_jwt

def configure_jwt(
        secret_key: str, 
        algorithm: str, 
        expire_minutes: int, 
        cookie_name="access_token", 
        cookie_secure=False,
        refresh_cookie_name="refresh_token",
        refresh_expire_days=7,
        ):
    """
    Вызывается корнем в init_app(). Заполняет настройки JWT.

    Зачем так: модуль переносимый, он не знает SECRET_KEY чужого
    проекта. Корень передаёт их сюда.
    """
    global SECRET_KEY, ALGORITHM, ACCESS_TOKEN_EXPIRE_MINUTES, COOKIE_NAME, COOKIE_SECURE, REFRESH_COOKIE_NAME, REFRESH_TOKEN_EXPIRE_DAYS
    SECRET_KEY = secret_key
    ALGORITHM = algorithm
    ACCESS_TOKEN_EXPIRE_MINUTES = expire_minutes
    COOKIE_NAME = cookie_name
    COOKIE_SECURE = cookie_secure
    REFRESH_COOKIE_NAME = refresh_cookie_name
    REFRESH_TOKEN_EXPIRE_DAYS = refresh_expire_days


# ═══════════════════════════════════════════════════════════════
# СОЗДАНИЕ ТОКЕНА
# ═══════════════════════════════════════════════════════════════
def create_access_token(data: dict, expires_delta: timedelta | None = None) -> str:
    """
    Создаёт JWT-токен.

    Args:
        data: данные для payload (например, {"sub": "admin"})
        expires_delta: время жизни токена (если None — из настроек)

    Returns:
        str: подписанный JWT-токен
    """
    # Копируем данные, чтобы не менять оригинал
    to_encode = data.copy()

    # Вычисляем срок годности токена
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(
            minutes=ACCESS_TOKEN_EXPIRE_MINUTES
        )

    # Добавляем в payload поле exp (срок годности)
    to_encode.update({"exp": expire})

    # Подписываем токен секретным ключом
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

    return encoded_jwt


# ═══════════════════════════════════════════════════════════════
# ПОЛУЧЕНИЕ ТЕКУЩЕГО ПОЛЬЗОВАТЕЛЯ (аналог current_user в Flask)
# ═══════════════════════════════════════════════════════════════
async def get_current_user(request: Request, db: AsyncSession = Depends(get_db),) -> User:
    """
    Достаёт пользователя по JWT-токену из HttpOnly cookie.

    Токен теперь хранится в cookie (httponly), а не в заголовке
    Authorization. Браузер автоматически шлёт cookie при запросе.


    Алгоритм:
    1. Получить токен из заголовка (это делает oauth2_scheme)
    2. Раскодировать токен и проверить подпись
    3. Достать username из payload
    4. Найти пользователя в БД
    5. Вернуть его (или 401 если что-то не так)
    """
    # Кэш на время запроса: require_route_permission и сам эндпоинт
    # получают одного и того же пользователя без повторного запроса к БД.
    cached_user = getattr(request.state, "current_user", None)
    if cached_user is not None:
        return cached_user

    # Ошибка «неавторизован» + заголовок WWW-Authenticate (стандарт OAuth2)
    credentials_exception = Unauthorized()


    # Достаём токен из cookie
    token = request.cookies.get(COOKIE_NAME)
    if token is None:
        raise credentials_exception

    try:
        # Раскодируем токен (проверяет подпись и срок годности)
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])

        # Достаём username (мы клали его в поле "sub")
        username: str = payload.get("sub")
        if username is None:
            raise credentials_exception

        token_data = TokenData(username=username)

    except JWTError:
        # Подпись неверна или токен просрочен — подозрительно, логируем
        logger.warning("Неверный или просроченный JWT-токен")
        raise credentials_exception

    # Ищем пользователя в БД
    result = await db.execute(
        select(User)
        .where(User.username == token_data.username)
        # роли — источник прав; группы — оргструктура (нужны бизнес-логике)
        .options(selectinload(User.roles), selectinload(User.groups))
    )
    user = result.scalar_one_or_none()

    if user is None:
        logger.warning("Токен валиден, но пользователь '%s' не найден в БД", token_data.username)
        raise credentials_exception

    # Кэшируем на время запроса (см. начало функции)
    request.state.current_user = user
    return user


# ═══════════════════════════════════════════════════════════════
# ПОЛУЧЕНИЕ АКТИВНОГО ПОЛЬЗОВАТЕЛЯ (с проверкой is_active)
# ═══════════════════════════════════════════════════════════════
async def get_current_active_user(
    current_user: User = Depends(get_current_user),
) -> User:
    """Проверяет, что пользователь активен (не заблокирован)."""
    if not current_user.is_active:
        logger.warning("Пользователь '%s' неактивен", current_user.username)
        raise InactiveUser(current_user.username)
    return current_user


# ═══════════════════════════════════════════════════════════════
# ПРОВЕРКА ПО ПРАВУ (фабрика зависимостей)
# ═══════════════════════════════════════════════════════════════
# Роли в коде НЕ проверяются: права раздаются ролям в админке, а админ
# имеет любое право по умолчанию (аксиома в User.has_permission).
# require_permission — точечная проверка права для особых случаев;
# основная проверка — require_route_permission (auth/rbac.py).

def require_permission(permission: str):
    """
    Пропускает админа или пользователя с конкретным правом.

    Право — строка вида "auth.users.view" (см. permissions.py).
    Админ проходит всегда (аксиома в User.has_permission), остальные —
    только если право есть у ролей их групп.

        Depends(require_permission("auth.users.view"))
    """
    async def dependency(current_user: User = Depends(get_current_active_user)) -> User:
        # Админ имеет любое право — аксиома в User.has_permission
        if not current_user.has_permission(permission):
            logger.warning(
                "Пользователь '%s' без права '%s' попытался получить доступ",
                current_user.username, permission,
            )
            raise Forbidden(f"Недостаточно прав (требуется право {permission})")
        return current_user

    return dependency