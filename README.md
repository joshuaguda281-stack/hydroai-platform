# HydroAI Groundwater Siting

HydroAI is a research and planning application for exploring potential borehole
sites. It combines an interactive map, a FastAPI analysis service, optional
PostGIS borehole and fault data, terrain inputs, rainfall data, and optional
vertical electrical sounding (VES) measurements.

The results are estimates for preliminary planning, not a substitute for a
qualified hydrogeological survey, geophysical interpretation, water-quality
testing, or regulatory approval.

## Features

- Search for a place or select a location on a satellite map.
- Estimate groundwater feasibility, drilling depth, static water level, and
  indicative drilling costs in Kenyan shillings.
- Include nearby borehole and fault-line records from PostGIS when available.
- Use an included trained model when its artifact is compatible; otherwise use
  the built-in spatial estimator.
- Show rainfall outlook and recent rainfall from Open-Meteo, with an offline
  coordinate-based approximation when the service is unavailable.
- Upload a VES CSV and view its interpreted layers.
- Register and sign in as a customer or drilling provider, then sign out.
- Preview a drilling-company directory, customer quote requests, and a driller
  services dashboard. The provider listings and quote requests are still demo-only.
- Review the API interactively at `/docs`.

## Requirements

- Python 3.11 or newer
- Node.js and npm (compatible with the Vite version in `frontend/package.json`)
- PostgreSQL with the PostGIS extension for local borehole/fault data

The API can run without a configured database, DEM GeoTIFF, or internet
connection, but those missing inputs reduce the analysis to fallback estimates.

## Quick start

### Run the complete app with Docker

Requires Docker Engine and Docker Compose:

```bash
docker compose up --build
```

Open <http://localhost:8080> for the app and
<http://localhost:8080/docs> for the API documentation. The Compose stack
includes the frontend, FastAPI backend, and PostGIS database. On its first
startup, PostGIS loads the sample data and applies the schema migrations.
Database files persist in a named Docker volume; `docker compose down` stops
the app without deleting them. The sample seed script truncates its tables, so
the initialization scripts are intentionally run only when the database
volume is first created.

The local database password defaults to `hydroai-local`. Set
`POSTGRES_PASSWORD` in a root `.env` file before the first startup to change
it, and use a URL-safe value. To change the frontend port, set `APP_PORT`.
These defaults are for local development; configure strong credentials and
HTTPS before exposing the stack publicly.

### 1. Start the API

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
cp .env.example .env
```

Edit `backend/.env` as needed, then export its values and start the service:

```bash
set -a
source .env
set +a
uvicorn main:app --reload --host 0.0.0.0 --port 8000
```

The API is available at <http://localhost:8000>; interactive API
documentation is at <http://localhost:8000/docs>.

### 2. Start the web app

In another terminal:

```bash
cd frontend
npm ci
cp .env.example .env.local
npm run dev
```

Open the local URL printed by Vite. The default frontend API address is
`http://localhost:8000/analyze-site`; set `VITE_API_URL` in
`frontend/.env.local` if the API is hosted elsewhere.

### 3. Enable accounts

The API uses the configured PostgreSQL database for account records and
sessions. In a shell where `HYDROAI_DB_DSN` is set, apply the additive account
schema from the repository root:

```bash
psql "$HYDROAI_DB_DSN" -f backend/migrations/001_auth.sql
```

Set `HYDROAI_CORS_ORIGINS` to the exact frontend origins, separated by commas.
For HTTPS deployments, set `HYDROAI_AUTH_COOKIE_SECURE=true`; keep the frontend
and API on the same site so the `HttpOnly`, `SameSite=Lax` session cookie works.
Sign-up requires a password with at least 12 characters. Account records are
persistent, but provider listings and quote requests remain sample/in-memory
data until their marketplace storage is implemented.

## Database setup (optional)

Set `HYDROAI_DB_DSN` in `backend/.env` to a PostgreSQL database with permission
to install PostGIS. In a shell where `HYDROAI_DB_DSN` is set, initialize the
included development schema and sample records from the repository root:

```bash
psql "$HYDROAI_DB_DSN" -f backend/seed_postgis.sql
```

**Warning:** `backend/seed_postgis.sql` truncates the `fault_lines` and
`boreholes` tables before inserting its small sample dataset. Do not run it
against a database containing records you need to keep.

To replace the sample boreholes with records from the included CSV, run this
after initializing the schema:

```bash
cd backend
python load_boreholes.py ../data/boreholes.csv --truncate
```

The loader truncates only `boreholes`; the sample fault lines remain. Omit
`--truncate` to append records instead. The importer accepts latitude/longitude,
depth, yield, successful/dry, and fluoride fields; see `data/boreholes.csv` for
the expected column names.

## Configuration

Copy `backend/.env.example` to `backend/.env`. The settings are:

| Variable | Purpose | Default |
| --- | --- | --- |
| `HYDROAI_DB_DSN` | PostgreSQL connection string | Local `hydroai` database |
| `HYDROAI_DEM_PATH` | Optional elevation GeoTIFF used for slope | `../data/dem.tif` |
| `HYDROAI_MODEL_PATH` | Optional trained model artifact | `models/groundwater_xgb.joblib` |
| `HYDROAI_SEARCH_RADIUS_M` | Nearby borehole search radius | `10000` |
| `HYDROAI_CORS_ORIGINS` | Allowed frontend origins for cookie-based auth | Local Vite origins |
| `HYDROAI_SESSION_TTL_HOURS` | Account session lifetime (1–720 hours) | `168` |
| `HYDROAI_AUTH_COOKIE_SECURE` | Require HTTPS for the session cookie | `false` (set `true` in production) |

Paths in the example file are relative to the `backend` directory, where the
API command above is run. The model artifact is included in
`backend/models/groundwater_xgb.joblib`; no DEM GeoTIFF is included.

For the frontend, copy `frontend/.env.example` to `frontend/.env.local` and set
`VITE_API_URL` to the full `/analyze-site` endpoint URL and
`VITE_AUTH_API_URL` to the API origin if it differs from that endpoint's origin.

## VES CSV format

VES uploads must be CSV files with numeric `ab2` and `rho_a` columns. An
example is available at `frontend/sample_ves.csv`. The API returns up to four
interpreted layers.

## API

`POST /analyze-site` accepts `multipart/form-data`:

| Field | Required | Description |
| --- | --- | --- |
| `latitude` | Yes | Latitude in decimal degrees |
| `longitude` | Yes | Longitude in decimal degrees |
| `intended_use` | No | `domestic` (default), `irrigation`, or `commercial` |
| `ves_csv` | No | VES CSV file |

Interactive API documentation is available at `GET /docs`, and the OpenAPI
schema at `GET /openapi.json`.

## Development checks

```bash
cd frontend
npm run lint
npm run build
```

For backend syntax validation:

```bash
cd backend
python -m compileall main.py load_boreholes.py train_model.py
```

## Model training

The included training script can load records from PostgreSQL or fall back to
the CSV:

```bash
cd backend
python train_model.py --csv-fallback ../data/boreholes.csv \
  --output models/groundwater_xgb.joblib
```

Training requires the Python dependencies in `backend/requirements.txt`.

## External services and limitations

- Open-Meteo provides rainfall and weather data when reachable.
- Nominatim (OpenStreetMap) provides place search in the web app.
- Esri World Imagery and OpenStreetMap provide map layers; follow their usage
  policies and attribution requirements.
- If live weather, terrain, or database information is unavailable, the service
  reports estimates based on fallback models. These are not field measurements.
- The site analysis accepts a map coordinate, so it can be used for small plots.
  It does not analyze a 1 m × 1 m grid: the output is a point estimate, and
  spatial accuracy depends on available terrain, survey, and borehole data.
- The marketplace shows fictional sample providers and indicative prices.
  Account sign-in is backed by PostgreSQL after applying the account migration;
  provider availability and quote requests are not yet connected to persistent
  company/application storage.
- The analysis API remains public. Configure exact `HYDROAI_CORS_ORIGINS` and
  HTTPS-only cookies before deployment; add rate limiting and operational
  monitoring before exposing account endpoints publicly.

## Repository layout

```text
backend/
  main.py                 FastAPI analysis API
  load_boreholes.py       CSV-to-PostGIS importer
  train_model.py          Model training utility
  seed_postgis.sql        Development PostGIS schema and sample data
  models/                 Included trained model artifact
data/
  boreholes.csv           Example borehole observations
frontend/
  src/                    React application
  sample_ves.csv          Example VES input
```
