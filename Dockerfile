# ─────────────────────────────────────────────────────────────────────────────
# HydroAI Platform — Django API + React/Vite frontend
#   Stage 1 builds the frontend; Stage 2 runs the Django API and serves its SPA.
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: build ────────────────────────────────────────────────────────────
FROM node:20-bookworm-slim AS builder

WORKDIR /app

# Copy workspace manifests for layer-cache efficiency
COPY package.json ./
COPY package-lock.json ./
COPY frontend/package.json frontend/package-lock.json ./frontend/

# Install workspace deps from the committed lockfile
RUN npm ci

# Copy full source
COPY . .

# Build the Vite SPA (output → frontend/dist)
RUN npm run build:frontend

# ── Stage 2: runtime ──────────────────────────────────────────────────────────
FROM python:3.12-slim AS runtime

RUN groupadd --system hydroai && useradd --system --gid hydroai --create-home hydroai

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app/backend \
    DJANGO_SETTINGS_MODULE=hydroai.settings

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY backend/ ./backend/
COPY data/ ./data/
COPY --from=builder /app/frontend/dist ./frontend/dist

RUN python backend/manage.py collectstatic --noinput
RUN chown -R hydroai:hydroai /app

USER hydroai

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:3000/health', timeout=3)" || exit 1

CMD ["sh", "-c", "python backend/manage.py migrate --fake-initial --noinput && gunicorn hydroai.wsgi:application --bind 0.0.0.0:3000 --workers 2"]
