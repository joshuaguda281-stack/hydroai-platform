# HydroAI Groundwater Siting

HydroAI is a research and planning application for exploring potential borehole
sites. It combines an interactive satellite map, a Django API, a
PostgreSQL-backed data store, rainfall and water-body lookups, and optional
vertical electrical sounding (VES) uploads.

Results are planning estimates, not a substitute for a qualified
hydrogeological survey, geophysical interpretation, water-quality testing, or
regulatory approval.

## Architecture

- `backend/` — Django API, PostgreSQL models/migrations, authentication, site
  analysis, provider profiles, quotes, evidence, and admin API.
- `frontend/` — React + Vite SPA served by the Django application.
  `frontend/src/platformData.js` is the single data/auth client for the API.

## Features

- Search for a place or select a location on a satellite map.
- Estimate groundwater feasibility, drilling depth, static water level, and
  indicative drilling costs in Kenyan shillings, using nearby borehole and
  fault-line records from PostgreSQL.
- Rainfall outlook and recent rainfall from Open-Meteo, with an offline
  coordinate-based approximation when the service is unavailable.
- Upload a VES CSV and view its interpreted layers.
- Google sign-up, sign-in, and sign-out for customer, drilling-provider, and
  administrator accounts (cookie sessions, Postgres-persisted).
- Drilling-provider directory, customer quote requests, and a driller portal.
- Evidence registry with review statuses, plus an admin portal over users,
  boreholes, fault lines, providers, quotes, evidence, settings, and audit logs.
- Django's built-in database admin at `/django-admin/`, alongside the existing
  React admin portal at `/admin`.

## Requirements

- Python 3.12+, Node.js 20+, and npm.
- Docker Engine with Compose (for the bundled PostgreSQL + app stack), or your
  own PostgreSQL 14+ instance.

## Quick start (Docker)

```bash
docker compose up --build
```

Open <http://localhost:8080>. The stack starts:

- `hydroai` — Django API + built frontend (port `${APP_PORT:-8080}`).
- `db` — `postgres:16-alpine` with a named volume (`hydroai_pgdata`).

On first startup against an empty database, the server creates its schema and
loads the sample boreholes, fault lines, provider profiles, evidence records,
and platform settings. Database files persist across restarts;
`docker compose down -v` deletes them.

Local database credentials default to user/password/database `hydroai`; set
`POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB` in a root `.env` file
before the first startup to change them. `DATABASE_URL` is derived from those
values for the app container.

## Local development without Docker

```bash
npm install
npm run build:frontend
python -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements.txt
backend/.venv/bin/python backend/manage.py migrate
backend/.venv/bin/python backend/manage.py createsuperuser
backend/.venv/bin/python backend/manage.py runserver 0.0.0.0:3000
```

The local default is SQLite (`backend/hydroai.sqlite3`). Set `DATABASE_URL` to
a PostgreSQL connection string before running migrations to use PostgreSQL.
Schema migrations and first-run sample data are applied by Django.
Open `http://localhost:3000/django-admin/` and sign in with the Django
superuser you created; the React portal remains at `http://localhost:3000/admin`
when running the Django server.

For Vite hot reload, run `npm run dev` from the repository root. It serves the
app at `http://localhost:5173` and proxies API requests to Django at
`http://localhost:3000`, so start Django first.

## Accounts and Google sign-in

Accounts live in the `users` table; sessions are `HttpOnly`, `SameSite=Lax`
cookies backed by the `auth_sessions` table. The account dialogs collect the
user's own details (name, email, password of 12+ characters, account type) as
the primary sign-up/sign-in path, with Google as a second, optional method:

- Email/password: `POST /auth/signup` and `POST /auth/signin` are issued the
  same session cookie.
- Google: Google Identity Services button → server-side ID token verification
  at `POST /auth/google` → session cookie.

The API ships with the platform's Google OAuth 2.0 Web client ID as the
default for `HYDROAI_GOOGLE_CLIENT_ID`, so the Google option activates as soon
as each serving origin (for example `http://localhost:8090` and your
production origin) is listed under that client's *Authorized JavaScript
origins* in Google Cloud Console → APIs & Services → Credentials.

`HYDROAI_BOOTSTRAP_ADMIN_EMAIL` (default `joshuaguda281@gmail.com`) is
auto-promoted to the administrator role on its first Google sign-in; the Admin
portal requires that role.

Seeded local accounts (first-run SQLite or Postgres): admin
`admin@hydroai.local` / `HydroAdmin2026!`, customer
`customer@hydroai.local` / `CustomerPass2026!`, provider
`provider@hydroai.local` / `ProviderPass2026!`. Change or remove these before
public exposure.

## API overview

`GET /health` reports the storage mode and database status. Notable routes:

| Route | Purpose |
| --- | --- |
| `POST /analyze-site` | Full site analysis (JSON or multipart with `ves_csv`) |
| `GET /spatial-layers` | Borehole and fault-line layers for the map |
| `GET /public-settings` | Public platform settings |
| `POST /auth/signup`, `POST /auth/signin`, `POST /auth/signout` | Email/password accounts |
| `GET /auth/google/config`, `POST /auth/google` | Google Identity Services sign-in |
| `GET /providers/me`, `POST /providers/profile` | Provider profiles |
| `POST /quotes`, `GET /quotes`, `PATCH /quotes/:id/status` | Quote requests |
| `GET /api/evidence/summary`, `/api/evidence/registry` | Evidence registry reads |
| `POST /api/boreholes/:id/evidence`, `PATCH /api/evidence/:id/review` | Evidence writes (`X-Evidence-API-Key`) |
| `/admin-api/*` | Admin portal: overview, models CRUD, bulk actions, seeding |

Evidence writes are disabled unless `HYDROAI_EVIDENCE_API_KEY` is set and the
request carries it in the `X-Evidence-API-Key` header.

## Configuration

| Variable | Purpose | Default |
| --- | --- | --- |
| `DATABASE_URL` | PostgreSQL connection string | unset → local SQLite |
| `HYDROAI_GOOGLE_CLIENT_ID` | Google OAuth 2.0 Web client ID | unset → Google sign-in disabled |
| `HYDROAI_BOOTSTRAP_ADMIN_EMAIL` | Google account promoted to admin | `joshuaguda281@gmail.com` |
| `HYDROAI_SEARCH_RADIUS_M` | Nearby borehole search radius | `10000` |
| `HYDROAI_CORS_ORIGINS` | Allowed frontend origins (comma-separated) | permissive |
| `HYDROAI_SESSION_TTL_HOURS` | Session lifetime (1–720 hours) | `168` |
| `HYDROAI_AUTH_COOKIE_SECURE` | Require HTTPS for the session cookie | `false` |
| `HYDROAI_EVIDENCE_API_KEY` | Shared secret enabling evidence writes | unset → disabled |
| `APP_PORT` / `PORT` | Host / container ports | `8080` / `3000` |
| `DJANGO_SECRET_KEY` | Django signing key | development-only fallback |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated Django hosts | `*` locally |

## VES CSV format

VES uploads must be CSV files with numeric `ab2` and `rho_a` columns (an
example ships in the frontend). The analysis returns up to four interpreted
layers.

## Development checks

```bash
npm run lint            # frontend lint
npm run build           # frontend production build
PYTHONPATH=backend backend/.venv/bin/python backend/manage.py check
PYTHONPATH=backend backend/.venv/bin/python backend/manage.py test api
```

## Deployment note

The repository also contains a `vercel.json` for a frontend-only Vercel
preview. That preview cannot reach the Django/Postgres backend, so accounts,
quotes, and admin features require the Docker deployment (or a separately
hosted API origin configured via `VITE_API_URL` / `VITE_AUTH_API_URL`).
