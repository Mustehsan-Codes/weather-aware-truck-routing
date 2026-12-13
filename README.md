# Weather-Aware Truck Routing

Plan a truck trip, compare up to three routes, and see the forecast weather risk the truck is expected to meet at each checkpoint, based on when it will actually be there.

- **Live app:** https://weather-routing-web.vercel.app
- **API:** https://weather-routing-api-beta.vercel.app/api/health/

The API runs on Vercel's free plan. The first request after a quiet period can take a few seconds while a function instance starts.

## What it does

1. You enter an origin and a destination (place search), a departure time, the cargo weight and a checkpoint spacing (10, 25 or 50 miles).
2. The backend asks Valhalla for truck routes. If fewer than three distinct routes come back, it routes real detours through via-points beside the main route. Routes are never invented: if only one or two distinct, plausible routes exist, that is what you get, with a notice.
3. Checkpoints are placed along each route at the chosen spacing. Each one gets an ETA from Valhalla's own segment timings.
4. The hourly Open-Meteo forecast is sampled **at each checkpoint's ETA**: wind interpolated between hours, rain + showers and snowfall from the hour containing the ETA.
5. Each checkpoint is classified with the assessment's wind, rain and snow tables plus the cargo-weight wind rules. The final risk is the worst factor. Missing weather is shown as **Not assessed**, never as Low.
6. Routes are ranked by fewest Severe miles, then fewest High miles, then lowest distance-weighted average risk, then shortest travel time. Routes with No Travel conditions, or with weather missing for more than 25% of the distance, are never recommended.
7. The map shows every route with a distance and time label, all routes' risk-coded checkpoints with popups, route summaries on click, and a corridor weather heatmap (wind, rain or snow) with a 0–48 h forecast slider. Route cards sit in one row below the map, and a table lists the selected route's checkpoints; it can be sorted and filtered, and a row click shows that checkpoint on the map.

## Running locally

Requirements: Python 3.10+ and Node 22+.

```bash
# API (http://localhost:8000)
cd backend
python -m venv .venv
.venv/bin/pip install -r requirements-dev.txt        # Windows: .venv\Scripts\pip
DJANGO_DEBUG=true .venv/bin/python manage.py runserver

# Frontend (http://localhost:5173), in a second terminal
cd frontend
npm ci
VITE_API_BASE_URL=http://localhost:8000 npm run dev
```

No API keys are needed. `backend/.env.example` and `frontend/.env.example` list every setting.

## Checks

```bash
cd backend
ruff check . && ruff format --check . && mypy && pytest
pytest -m live          # optional: calls the real providers

cd frontend
npm run lint && npm run format:check && npm run typecheck && npm test && npm run build
```

GitHub Actions runs all of these (except the live tests) on every push. See [docs/TESTING.md](docs/TESTING.md) for the results.

## Deploying

Both parts are Vercel projects created from this repository (Hobby plan, no payment method).

| Project | Root directory | Settings |
|---|---|---|
| API | `backend` | Django preset (detected from `manage.py`). Env: `DJANGO_SECRET_KEY` (secret, random), `DJANGO_DEBUG=false`, `CORS_ALLOWED_ORIGINS=https://<frontend>.vercel.app` |
| Frontend | `frontend` | Vite preset. Env: `VITE_API_BASE_URL=https://<api>.vercel.app` |

Vercel adds a suffix when a project name is taken, so read the real domains from the dashboard before setting the two URLs. After changing an env var, redeploy that project. `GET /api/health/` reports `cors_configured: true` once the API has an allowed origin.

Why Vercel and not the originally planned Render: see [docs/TECHNICAL_DECISIONS.md](docs/TECHNICAL_DECISIONS.md#hosting).

## Data sources and attribution

| Service | Used for | Terms |
|---|---|---|
| [Valhalla](https://valhalla1.openstreetmap.de) (FOSSGIS public server) | Truck routing | Fair use, at most 1 request/s; routing data © OpenStreetMap contributors |
| [Open-Meteo](https://open-meteo.com) | Hourly forecasts | Free for non-commercial use; data [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| [Photon](https://photon.komoot.io) by komoot | Place search | Fair use; © OpenStreetMap contributors |
| [OpenFreeMap](https://openfreemap.org) | Basemap tiles | Free; © OpenMapTiles, © OpenStreetMap contributors |

All of them are free and need no key. The app credits each one where its data is shown.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how a request flows, and the core algorithms
- [docs/TECHNICAL_DECISIONS.md](docs/TECHNICAL_DECISIONS.md): choices, assumptions and known limitations
- [docs/API.md](docs/API.md): endpoints, request and response shapes, error codes
- [docs/TESTING.md](docs/TESTING.md): what is tested and the latest results
- [docs/DEV_LOG.md](docs/DEV_LOG.md): time log
- [docs/LOOM_SCRIPT.md](docs/LOOM_SCRIPT.md): walkthrough outline
