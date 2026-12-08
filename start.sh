#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "==> Building HydroAI Frontend..."
cd "$ROOT_DIR/frontend"
npm run build

echo "==> Starting Unified HydroAI App (Frontend + Backend + Admin) on http://0.0.0.0:8000 ..."
cd "$ROOT_DIR/backend"
exec "$ROOT_DIR/backend/.venv/bin/uvicorn" main:app --host 0.0.0.0 --port 8000
