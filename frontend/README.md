# HydroAI frontend

This React and Vite application provides the HydroAI map-based groundwater
siting interface. It calls the Django API at `VITE_API_URL` (defaults to the
same origin; the local backend listens on port `3000`).

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Available scripts:

- `npm run dev` — start the development server
- `npm run build` — create a production build in `dist/`
- `npm run preview` — preview the production build
- `npm run lint` — run Oxlint

See the repository [README](../README.md) for backend setup, database
configuration, API details, and project limitations.
