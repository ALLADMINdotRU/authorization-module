# ═══════════════════════════════════════════════════════════════
# Базовый образ: Python 3.12 (slim = лёгкая версия)
# ═══════════════════════════════════════════════════════════════
FROM python:3.12-slim

# Рабочая папка внутри контейнера
WORKDIR /app

# ── 1. Копируем зависимости и ставим их ──
# (сначала отдельно — чтобы Docker кэшировал этот слой)
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# ── 2. Копируем весь код ──
COPY . .

#CMD ["uvicorn", "main:fastapi_app", "--host", "0.0.0.0", "--port", "8000"]
CMD ["sh", "-c", "alembic upgrade head && uvicorn main:fastapi_app --host 0.0.0.0 --port 8000"]

