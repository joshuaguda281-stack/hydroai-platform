# ─────────────────────────────────────────────────────────────────────────────
# HydroAI Platform — single-image build
#   Stage 1 (builder):  installs all deps with bun and builds the React/Vite SPA
#   Stage 2 (runtime):  production Node image — Express serves SPA + API
# ─────────────────────────────────────────────────────────────────────────────

# ── Stage 1: build ────────────────────────────────────────────────────────────
FROM oven/bun:1-alpine AS builder

WORKDIR /app

# Copy lockfile and workspace manifests for layer-cache efficiency
COPY bun.lock ./
COPY package.json ./
COPY frontend/package.json ./frontend/

# Install all workspace deps via bun
RUN bun install --frozen-lockfile

# Copy full source
COPY . .

# Build the Vite SPA (output → frontend/dist)
RUN bun run build:frontend

# ── Stage 2: runtime ──────────────────────────────────────────────────────────
FROM node:22-alpine AS runtime

# Non-root user for least privilege
RUN addgroup -S hydroai && adduser -S hydroai -G hydroai

WORKDIR /app

# Copy production root deps (Express, multer, cookie-parser, firebase, multer)
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts 2>&1 | tail -5

# Copy application code
COPY server.js ./
COPY server/    ./server/
COPY data/      ./data/

# Copy the built frontend from the builder stage
COPY --from=builder /app/frontend/dist ./frontend/dist

USER hydroai

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

CMD ["node", "server.js"]
