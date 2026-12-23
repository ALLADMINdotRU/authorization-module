# ═══════════════════════════════════════════════════════════════
# auth/services/ldap_service.py
# ═══════════════════════════════════════════════════════════════
"""
LDAP-сервис: аутентификация, поиск, фабрика конфигурации.

Ключевая идея: LDAP-библиотека (ldap3) — СИНХРОННАЯ.
Поэтому все синхронные вызовы LDAP оборачиваем в run_in_executor,
чтобы не блокировать event loop FastAPI.
"""

import asyncio
import logging

from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError 
from sqlalchemy.ext.asyncio import AsyncSession

from ..models import User, Role, Group, LDAPServer
from ..constants import DEFAULT_GROUP_NAME, DEFAULT_ROLE_NAME
from ..exceptions import LDAPServerAlreadyExists, LDAPConnectionFailed,LDAPUserNotFound
from . import photo_service

from ..ldap import (
    LDAPConfig,
    LDAPConnection,
    LDAPRepository,
    LDAPBindError,
    LDAPConnectionError,
)

logger = logging.getLogger(__name__)


# ═══════════════════════════════════════════════════════════════
# ФАБРИКА: LDAPServer (модель БД) → LDAPConfig (для библиотеки)
# ═══════════════════════════════════════════════════════════════
def build_ldap_config(server: LDAPServer, username: str = None, password: str = None) -> LDAPConfig:
    """
    Создать LDAPConfig из модели LDAPServer.

    Логика выбора учётки:
    - переданы username+password → аутентификация пользователя
    - иначе → bind-учётка сервера (админские операции)
    """
    if username and password:                                                       # если есть имя юзера И он с паролём... т.е. для авторизации пользователя на сайте
        ldap_user = username
        ldap_password = password
        if '@' not in ldap_user and '\\' not in ldap_user and server.domain:        # 
            ldap_user = f"{ldap_user}@{server.domain}"
    else:                                                                          # если нет имени Юзернейма или Пассворда... т.е. это подключение к LDAP где логин и пароль берется из БД конфигурации сервера LDAP
        ldap_user = server.bind_username or ''
        ldap_password = server.get_bind_password()   # расшифровываем пароль

    server_url = server.host
    if server.port and server.port not in (389, 636):
        server_url = f"{server_url}:{server.port}"

    logger.debug(
        "LDAP config: url=%s, user=%s, base_dn=%s, ssl=%s",
        server_url, ldap_user, server.base_dn, server.use_ssl,
    )

    return LDAPConfig(
        server_url=server_url,
        user=ldap_user,
        password=ldap_password,
        base_dn=server.base_dn or '',
        use_ssl=server.use_ssl,
    )


# ═══════════════════════════════════════════════════════════════
# ПОЛУЧЕНИЕ АКТИВНЫХ СЕРВЕРОВ (async, заменяет get_active_servers)
# ═══════════════════════════════════════════════════════════════
async def get_active_servers(db: AsyncSession) -> list[LDAPServer]:
    """Все активные LDAP-серверы, отсортированные по приоритету."""
    result = await db.execute(
        select(LDAPServer).where(LDAPServer.is_active == True)  # noqa: E712
        .order_by(LDAPServer.priority)
    )
    return list(result.scalars().all())


# ═══════════════════════════════════════════════════════════════
# СИНХРОННАЯ LDAP-АУТЕНТИФИКАЦИЯ (будет запущена в потоке)
# ═══════════════════════════════════════════════════════════════
def _authenticate_ldap_sync(server: LDAPServer, username: str, password: str) -> bool:
    """
    Синхронная проверка логина/пароля через LDAP.

    Эта функция СИНХРОННАЯ — она будет вызвана через run_in_executor.

    Returns:
        True если подключение (bind) успешно = пароль верный
    """
    config = build_ldap_config(server, username=username, password=password)
    try:
        with LDAPConnection(config) as conn:
            return conn.is_connected
    except (LDAPBindError, LDAPConnectionError) as e:
        logger.warning(f"LDAP-аутентификация не удалась: {e}")
        return False
    except Exception as e:                       # ← ловим ВСЁ остальное
        logger.error(f"Неожиданная ошибка LDAP: {type(e).__name__}: {e}")
        return False

# ═══════════════════════════════════════════════════════════════
# СИНХРОННЫЙ ПОИСК ПОЛЬЗОВАТЕЛЯ (для получения данных из LDAP)
# ═══════════════════════════════════════════════════════════════
def _search_ldap_sync(server: LDAPServer, search_filter: str, attributes: list = None):
    """Синхронный поиск в LDAP (для run_in_executor)."""
    config = build_ldap_config(server)
    with LDAPConnection(config) as conn:
        repo = LDAPRepository(conn)
        return repo.search_users(search_filter, attributes=attributes)


# ═══════════════════════════════════════════════════════════════
# АСИНХРОННАЯ АУТЕНТИФИКАЦИЯ ЧЕРЕЗ LDAP (главная функция)
# ═══════════════════════════════════════════════════════════════
async def authenticate_ldap(db: AsyncSession, username_input: str, password: str):
    """
    Аутентифицировать пользователя через LDAP.

    Алгоритм:
    1. Разобрать логин (user@domain → user + domain)
    2. Взять активные серверы
    3. Для каждого: проверить пароль (в потоке, через run_in_executor)
    4. Найти/создать пользователя в БД

    Returns:
        User или None
    """
    # 1. Парсим логин
    username, input_domain = _parse_username(username_input)                        # разбиваем на логин и домен

    # 2. Активные серверы
    servers = await get_active_servers(db)
    logger.debug("Активных LDAP-серверов: %d", len(servers))
    
    if not servers:
        logger.warning("Нет активных LDAP-серверов")
        return None

    # 3. Если указан домен — фильтруем
    if input_domain:
        servers = [s for s in servers if s.domain == input_domain]
        if not servers:
            return None

    # 4. Пробуем каждый сервер
    for server in servers:
        # Формируем полный логин
        auth_username = username_input if input_domain else (                       # если домен в логине этот, то берем введеный логин как есть в противном случаем (если домена в логине не указано)
            f"{username}@{server.domain}" if server.domain else username            # если у сервера указан домен. то формируем логин + домен иначе просто логин
        )

        # Асинхронно вызываем синхронную LDAP-проверку
        loop = asyncio.get_running_loop()
        ok = await loop.run_in_executor(
            None, _authenticate_ldap_sync, server, auth_username, password
        )

        if not ok:
            continue  # пароль не подошёл → следующий сервер

        # Пароль верен → ищем пользователя в БД
        db_username = f"{username}@{server.domain}" if server.domain else username
        result = await db.execute(
            select(User).where(
                (User.username == db_username) & (User.auth_method == "ldap")
            )
        )
        user = result.scalar_one_or_none()

        if user:
            return user

        # Пользователя нет → создаём если разрешено
        if server.auto_login_enabled:
            return await _create_user_from_ldap(db, username, server)

        return None

    logger.warning(f"Аутентификация не удалась для {username_input}")
    return None



# ═══════════════════════════════════════════════════════════════
# АУТЕНТИФИКАЦИЯ ПО EMAIL (поиск в LDAP по атрибуту mail)
# ═══════════════════════════════════════════════════════════════
async def authenticate_ldap_by_email(db: AsyncSession, email: str, password: str):
    """
    Найти LDAP-пользователя ПО EMAIL и проверить пароль.

    Нужна для случая: пользователь логинится по email, в БД его нет,
    но в LDAP есть пользователь с таким атрибутом mail.

    Алгоритм:
    1. Для каждого сервера ищем пользователя по фильтру (mail=email)
    2. Нашли → берём его sAMAccountName (короткий логин)
    3. Проверяем пароль через bind с этим логином
    4. Пароль верен → находим/создаём пользователя в БД

    Returns:
        User или None
    """
    servers = await get_active_servers(db)
    if not servers:
        logger.warning("Нет активных LDAP-серверов")
        return None

    loop = asyncio.get_running_loop()                                                # ← получение ссылки на __текущий цикл событий (event loop) т.е. текущий поток

    for server in servers:
        # ── 1. Поиск пользователя по email (серверной учёткой) ──
        # _search_ldap_sync использует bind-учётку сервера и ищет по фильтру.
        # Фильтр "(mail=ivanov@email.com)" — LDAP-синтаксис: найти запись,
        # у которой атрибут mail равен email.
        try:
            users = await loop.run_in_executor(
                None,                                                               # None = стандартный пул потоков
                _search_ldap_sync,                                                  # какая синхронная функция
                server,                                                             # её аргументы
                f"(mail={email})",                                                  # её аргументы
                ["sAMAccountName", "mail"],   # нужен короткий логин                # её аргументы
            )
        except Exception as e:
            logger.warning("Ошибка поиска по email '%s': %s", email, e)
            continue

        if not users:
            continue   # на этом сервере нет такого email → следующий

        sam = users[0].get("sAMAccountName")
        if not sam:
            continue   # нашли, но без sAMAccountName — пропускаем

        # ── 2. Формируем логин для проверки пароля ──
        # как и в обычной аутентификации: добавляем домен сервера
        auth_username = f"{sam}@{server.domain}" if server.domain else sam

        # ── 3. Проверяем пароль (bind с найденным логином) ──
        ok = await loop.run_in_executor(
            None, _authenticate_ldap_sync, server, auth_username, password
        )
        if not ok:
            continue   # пароль не подошёл → следующий сервер

        # ── 4. Пароль верен → ищем пользователя в БД ──
        db_username = f"{sam}@{server.domain}" if server.domain else sam
        result = await db.execute(
            select(User).where(
                (User.username == db_username) & (User.auth_method == "ldap")
            )
        )
        user = result.scalar_one_or_none()
        if user:
            return user

        # ── 5. Пользователя нет → создаём (если разрешено) ──
        if server.auto_login_enabled:
            return await _create_user_from_ldap(db, sam, server)

        return None

    logger.warning("Аутентификация по email не удалась: %s", email)
    return None


# ═══════════════════════════════════════════════════════════════
# ПОЛУЧЕНИЕ ДАННЫХ ПОЛЬЗОВАТЕЛЯ ИЗ LDAP (async)
# ═══════════════════════════════════════════════════════════════
async def get_ldap_user_data(db: AsyncSession, username: str, server: LDAPServer = None) -> dict:
    """Получить данные пользователя из LDAP (ФИО, отдел и т.д.)."""
    if server is None:
        servers = await get_active_servers(db)
        if not servers:
            return {}
        server = servers[0]

    loop = asyncio.get_running_loop()
    try:
        users = await loop.run_in_executor(
            None, _search_ldap_sync, server, f"(sAMAccountName={username})", None
        )
        return users[0] if users else {}
    except (LDAPBindError, LDAPConnectionError) as e:
        logger.error(f"Ошибка получения данных из LDAP: {e}")
        return {}


# ═══════════════════════════════════════════════════════════════
# СОЗДАНИЕ ПОЛЬЗОВАТЕЛЯ В БД ИЗ LDAP (async)
# ═══════════════════════════════════════════════════════════════
async def _create_user_from_ldap(db: AsyncSession, username: str, server: LDAPServer) -> User:
    """Создать пользователя в БД на основе данных из LDAP."""
    full_username = f"{username}@{server.domain}" if server.domain else username

    # Проверяем что нет дубля
    result = await db.execute(select(User).where(User.username == full_username))
    if result.scalar_one_or_none():
        return result.scalar_one_or_none()

    # Получаем данные из LDAP
    ldap_data = await get_ldap_user_data(db, username, server)
    if not ldap_data:
        return None

    # Создаём
    user = User(
        username=full_username,
        auth_method="ldap",
        is_active=True,
        full_name=ldap_data.get("cn"),
        company=ldap_data.get("company"),
        department=ldap_data.get("department"),
        position=ldap_data.get("title"),
        mobile_phone=ldap_data.get("mobile"),
        ip_phone=ldap_data.get("ipPhone"),
        messenger=ldap_data.get("pager"),
        email=ldap_data.get("mail"),
    )

    # Группа "users" и роль "user" по умолчанию (как у локальных пользователей)
    group_result = await db.execute(select(Group).where(Group.name == DEFAULT_GROUP_NAME))
    default_group = group_result.scalar_one_or_none()
    if default_group:
        user.groups.append(default_group)

    role_result = await db.execute(select(Role).where(Role.name == DEFAULT_ROLE_NAME))
    default_role = role_result.scalar_one_or_none()
    if default_role:
        user.roles.append(default_role)

    db.add(user)
    await db.commit()
    await db.refresh(user)

    # Сохраняем фото из LDAP (thumbnailPhoto → avatar, jpegPhoto → profile)
    await photo_service.save_photo_from_ldap(
        db,
        user,
        thumbnail_b64=ldap_data.get("thumbnailPhoto"),
        jpeg_b64=ldap_data.get("jpegPhoto"),
    )

    logger.info(f"Создан LDAP-пользователь: {full_username}")
    return user


# ═══════════════════════════════════════════════════════════════
# Импортировать пользователя домена в БД вручную.
# ═══════════════════════════════════════════════════════════════
async def import_ldap_user(db: AsyncSession, server: LDAPServer, username: str, is_active: bool = True) -> User:
    """
    Импортировать пользователя домена в БД вручную.

    - если пользователя ещё нет в БД — создаём (с фото, ролью user);
    - если уже есть — просто обновляем is_active (разблокировать/заблокировать).

    Args:
        db: сессия БД
        server: LDAP-сервер
        username: sAMAccountName (короткий логин)
        is_active: False = добавить и сразу заблокировать (запретить вход)

    Returns:
        User — созданный (или обновлённый) пользователь

    Raises:
        LDAPUserNotFound: если пользователя нет в домене
    """
    full_username = f"{username}@{server.domain}" if server.domain else username

    # ── 1. Уже есть в БД? ──
    result = await db.execute(select(User).where(User.username == full_username))
    existing = result.scalar_one_or_none()

    if existing:
        existing.is_active = is_active
        await db.commit()
        await db.refresh(existing)
        logger.info("Обновлён is_active=%s у LDAP-пользователя '%s'", is_active, full_username)
        return existing

    # ── 2. Нет — создаём через _create_user_from_ldap (с фото и ролью) ──
    user = await _create_user_from_ldap(db, username, server)
    if not user:
        raise LDAPUserNotFound(username)

    user.is_active = is_active
    await db.commit()
    await db.refresh(user)

    logger.info("Импортирован LDAP-пользователь '%s' (is_active=%s)", full_username, is_active)
    return user


# ═══════════════════════════════════════════════════════════════
# Получить список пользователей домена (из LDAP) с пагинацией
# ═══════════════════════════════════════════════════════════════
async def get_ldap_users(
    db: AsyncSession,
    server: LDAPServer,
    page: int = 1,
    limit: int = 20,
) -> tuple[list[dict], int]:
    """
    Получить список пользователей домена (из LDAP) с пагинацией.

    Для каждого доменного пользователя добавляем пометки:
    - in_db     — есть ли уже в нашей БД;
    - is_active — активен ли (True = не заблокирован, вход разрешён).

    Args:
        db: сессия БД
        server: LDAP-сервер (откуда берём пользователей)
        page: номер страницы (начиная с 1)
        limit: размер страницы

    Returns:
        (items, total):
            items — список словарей доменных пользователей
            total — сколько всего пользователей в домене
    """

    # ── 1. Загружаем ВСЕХ LDAP-пользователей из БД одним запросом ──
    # Чтобы потом не дёргать БД на каждого доменного пользователя,
    # берём всех сразу и кладём в словарь {username: user}.
    query = select(User).where(User.auth_method == "ldap")
    if server.domain:
        query = query.where(User.username.endswith(f"@{server.domain}"))

    result = await db.execute(query)
    db_users = {u.username: u for u in result.scalars().all()}

    # ── 2. Ищем пользователей в LDAP (синхронно → в отдельном потоке) ──
    search_filter = server.search_filter or "(objectClass=person)"
    loop = asyncio.get_running_loop()

    def _search():
        with LDAPConnection(build_ldap_config(server)) as conn:
            repo = LDAPRepository(conn)
            return repo.search_users_paged(search_filter, page, limit)

    items, total = await loop.run_in_executor(None, _search)

    # ── 3. Добавляем пометки (in_db, is_active) к каждому ──
    domain_users = []
    for ldap_user in items:
        sam = ldap_user.get("sAMAccountName")
        # В БД username хранится как "sam@domain" (см. _create_user_from_ldap)
        full_username = f"{sam}@{server.domain}" if server.domain else sam

        db_user = db_users.get(full_username)

        domain_users.append({
            "username": sam,
            "full_name": ldap_user.get("cn") or ldap_user.get("displayName"),
            "email": ldap_user.get("mail"),
            "thumbnail": ldap_user.get("thumbnailPhoto"),   # base64 аватар
            "in_db": db_user is not None,
            "is_active": db_user.is_active if db_user else True,
        })

    return domain_users, total



# ═══════════════════════════════════════════════════════════════
# ВСПОМОГАТЕЛЬНАЯ: парсинг логина
# ═══════════════════════════════════════════════════════════════
def _parse_username(username_input: str) -> tuple[str, str | None]:
    """Разобрать логин на (username, domain)."""
    if '@' in username_input:
        parts = username_input.split('@', 1)
        return parts[0], parts[1]
    elif '\\' in username_input:
        parts = username_input.split('\\', 1)
        return parts[1], parts[0]
    return username_input, None

# ═══════════════════════════════════════════════════════════════
# ═══════════════════════════════════════════════════════════════
# БЛОК: CRUD ДЛЯ LDAP-СЕРВЕРОВ
# ═══════════════════════════════════════════════════════════════
# Эти функции используются роутером ldap_servers.py.
# Вся работа с БД асинхронная (await), сессия db приходит параметром.

# ═══════════════════════════════════════════════════════════════
# СПИСОК LDAP-СЕРВЕРОВ (с пагинацией)
# ═══════════════════════════════════════════════════════════════
async def get_all_servers(
        db: AsyncSession,
        page: int = 1,
        limit: int = 20,
        sort_by: str = "id",
        sort_order: str = "asc",
        ) -> tuple[list[LDAPServer], int]:
    """
    Получить ВСЕ LDAP-серверы (включая неактивные) + общее количество.

    (включая неактивные — админ должен видеть и отключенные серверы)

    Args:
        db: сессия БД
        page: номер страницы (начиная с 1)
        limit: размер страницы
        sort_by: поле сортировки — любая колонка таблицы ldap_servers ("id", "name", "host", "port", "priority", ...)
        sort_order: направление — "asc" или "desc"
    Returns:
        (items, total)
    """
    # ── 1. Общее количество ──
    total = (await db.execute(select(func.count()).select_from(LDAPServer))).scalar() or 0

    # ── 2. Сортировка (безопасно: только реальные колонки) ──
    column = LDAPServer.__table__.columns.get(sort_by, LDAPServer.__table__.columns["id"])
    order = column.desc() if sort_order.lower() == "desc" else column.asc()

    # ── 3. Страница (сортировка по приоритету) ──
    query = (
        select(LDAPServer)
        .order_by(order)
        .offset((page - 1) * limit)
        .limit(limit)
    )
    items = list((await db.execute(query)).scalars().all())

    return items, total



async def get_server_by_id(db: AsyncSession, server_id: int) -> LDAPServer | None:
    """
    Найти сервер по ID (или None, если не найден).
    """
    return await db.get(LDAPServer, server_id)


# ═══════════════════════════════════════════════════════════════
# Создание LDAP сервера 
# ═══════════════════════════════════════════════════════════════
async def create_server(db: AsyncSession, bind_password: str | None = None, **kwargs,) -> LDAPServer:
    """
    Создать новый LDAP-сервер.

    Args:
        db: сессия БД
        bind_password: bind-пароль (шифруется отдельно, не в kwargs)
        **kwargs: остальные поля (name, host, port, domain, ...)

    Почему bind_password отдельно:
        Пароль нельзя просто положить в объект — его нужно ЗАШИФРОВАТЬ.
        А остальные поля можно присвоить напрямую через **kwargs.

    Returns:
        LDAPServer — созданный объект

    Raises:
        ValueError — если сервер с таким именем уже существует
    """
    # ── 1. Проверяем уникальность имени ──
    if "name" in kwargs:
        result = await db.execute(
            select(LDAPServer).where(LDAPServer.name == kwargs["name"])
        )
        if result.scalar_one_or_none():
            raise LDAPServerAlreadyExists(kwargs["name"])

    # ── 2. Создаём объект (остальные поля через **kwargs) ──
    # LDAPServer(**kwargs) = LDAPServer(name="DC01", host="...", port=389, ...)
    server = LDAPServer(**kwargs)

    # ── 3. Шифруем пароль (если передан) ──
    # set_bind_password() внутри вызывает Fernet-шифрование
    if bind_password:
        server.set_bind_password(bind_password)

    # ── 4. Сохраняем в БД ──
    db.add(server)          # добавляем объект в сессию
    try:
        await db.commit()       # фиксируем (INSERT в БД)
    except IntegrityError:
        # защита от «гонки»: имя занято между проверкой и вставкой
        await db.rollback()
        logger.error("Дубликат имени при создании LDAP-сервера '%s'", server.name)
        raise LDAPServerAlreadyExists(server.name)
    
    await db.refresh(server)  # перечитать из БД (получить id, created_at)

    logger.info("Создан LDAP-сервер '%s' (id=%s)", server.name, server.id)
    return server


# ═══════════════════════════════════════════════════════════════
# Обновить данные существующего LDAP сервера 
# ═══════════════════════════════════════════════════════════════
async def update_server(db: AsyncSession, server: LDAPServer, bind_password: str | None = None, **kwargs,) -> LDAPServer:
    """
    Обновить существующий сервер.

    Args:
        db: сессия БД
        server: существующий объект LDAPServer (из БД)
        bind_password: новый пароль (если нужно сменить; None = не менять)
        **kwargs: поля для обновления (только переданные клиентом)

    Логика пароля:
        - если bind_password передан → шифруем и сохраняем
        - если не передан (None) → оставляем старый пароль нетронутым
    """
    # ── 1. Обновляем обычные поля ──
    # Проходим по всем переданным полям
    for field, value in kwargs.items():
        # hasattr(server, field) — есть ли такое поле у модели
        # value is not None — не обновляем если пришёл None
        if hasattr(server, field) and value is not None:
            setattr(server, field, value)   # server.field = value

    # ── 2. Шифруем пароль, если прислали новый ──
    if bind_password:
        server.set_bind_password(bind_password)

    # ── 3. Сохраняем ──
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        logger.error("Дубликат имени при обновлении LDAP-сервера id=%s", server.id)
        raise LDAPServerAlreadyExists(server.name)

    await db.refresh(server)

    logger.info("Обновлён LDAP-сервер '%s' (id=%s)", server.name, server.id)
    return server


# ═══════════════════════════════════════════════════════════════
# Удалить LDAP сервер
# ═══════════════════════════════════════════════════════════════
async def delete_server(db: AsyncSession, server: LDAPServer) -> None:
    """
    Удалить сервер из БД.
    """
    await db.delete(server)
    await db.commit()

    logger.warning("Удалён LDAP-сервер '%s' (id=%s)", server.name, server.id)


# ═══════════════════════════════════════════════════════════════
# БЛОК: ПРОВЕРКА ПОДКЛЮЧЕНИЯ
# ═══════════════════════════════════════════════════════════════

async def test_connection(db: AsyncSession, server: LDAPServer,) -> tuple[bool, str]:
    """
    Проверить подключение к LDAP-серверу.

    Используется в админке, чтобы проверить настройки сервера
    без перезапуска приложения.

    Args:
        db: сессия БД
        server: LDAP-сервер для проверки

    Returns:
        tuple[bool, str] — (успех, сообщение)
            успех    — True, если подключение (bind) прошло;
            сообщение — "Подключение успешно" или текст ошибки.

    Важно: сама проверка СИНХРОННАЯ (ldap3 блокирует), поэтому
    оборачиваем её в run_in_executor, чтобы не блокировать event loop.
    """
    loop = asyncio.get_running_loop()

    # Запускаем синхронную проверку в отдельном потоке
    ok, error_text = await loop.run_in_executor(
        None,                  # None = стандартный пул потоков
        _test_connection_sync,  # синхронная функция
        server,                # её аргумент
    )

    return ok, error_text


def _test_connection_sync(server: LDAPServer) -> tuple[bool, str]:
    """
    Синхронная проверка подключения.

    Эта функция СИНХРОННАЯ (не async) — она блокирует поток,
    пока идёт LDAP-запрос. Поэтому вызывается через run_in_executor.

    Args:
        server: LDAP-сервер для проверки

    Returns:
        tuple[bool, str] — (успех, сообщение)
    """
    # Строим конфиг из модели (используем bind-учётку сервера)
    config = build_ldap_config(server)

    try:
        # with LDAPConnection(config) — открываем соединение
        # conn.is_connected — проверяем что bind прошёл
        with LDAPConnection(config) as conn:
            return conn.is_connected, "Подключение успешно"
    except (LDAPBindError, LDAPConnectionError) as e:
        # Неверные учётки или сервер недоступен
        logger.error("Ошибка подключения к LDAP (%s): %s", config.server_url, e)
        return False, f"Ошибка: {e}"
    except Exception as e:
        logger.error("Неожиданная ошибка LDAP: %s: %s", type(e).__name__, e)
        return False, f"Ошибка: {e}"