# Architecture

```text
Browser (React + MapLibre)
   │  HTTPS, JSON, CORS allowlist
   ▼
Django REST API  ──► Valhalla        (truck routes)
   │             ──► Open-Meteo      (hourly forecasts)
   │             ──► Photon          (place search)
   ▼
Response: routes, checkpoints, risk, ranking, heatmap grid
```

The browser never calls the routing or weather providers. All calculations happen on the server, and the frontend only displays what the API returns, after validating it with zod.

## Backend layout (`backend/`)

| Package | Responsibility |
|---|---|
| `trips/domain` | Pure, typed functions with no Django or HTTP imports: geometry, checkpoints, ETA, weather sampling, risk, metrics, ranking, vehicle weight |
| `trips/providers` | Adapters for Valhalla, Open-Meteo and Photon, plus a shared HTTP session with retries, rate limiters and the weather call budget |
| `trips/services` | Orchestration: alternative routes, the weather grid, and the trip planner that ties everything together |
| `trips/api` | DRF serializers (input validation), views, response presenter, error mapping, throttles |
| `config` | Settings, all read from environment variables |

## A trip plan, step by step

`POST /api/trips/plan/` → `TripPlanView` → `TripPlanner.plan()`:

1. **Validate input** (`serializers.py`):
   - coordinates in range; origin and destination 1–1,500 straight-line miles apart
   - departure between 1 h ago and 7 days ahead, with a time zone offset
   - cargo 1–80,000 lb; spacing 10, 25 or 50
2. **Routes** (`services/alternatives.py`):
   - One Valhalla request with `costing: truck`, `alternates: 2` and the gross vehicle weight.
   - If fewer than 3 distinct routes return, try via-points to either side of the main route, at 50%, 30% and 70% along it. A near ring (15% of the route length, 10–80 mi) is tried before a wider one (30%, 20–120 mi), with at most 8 attempts in all.
   - Near offsets come first because the public Valhalla server rejects routes with via-points longer than 1,500 km (error 154), which wide detours on long trips often exceed.
   - A detour is kept only if it is:
     - **distinct**: under 80% of its length within 0.25 mi of an accepted route
     - **plausible**: at most 1.8× the main route's duration and length (the ranking puts weather before time, so a slower but drier route is a real option)
     - **not doubling back**: at most 2% of it within 0.25 mi of a part of itself at least 2 mi further on
3. **Checkpoints** (`domain/checkpoints.py`):
   - Placed at mile 0, every N miles, and at the destination (merged if within 0.5 mi of the last one).
   - Positions are interpolated along the actual line.
   - Each checkpoint "represents" the stretch halfway to its neighbours, so represented miles add up to the route length.
4. **ETA** (`domain/eta.py`): Valhalla's maneuvers give the time and distance of each segment. These build a distance → elapsed-time function, and ETA = departure + time at the checkpoint's mile. No rest breaks, traffic or weather slowdowns.
5. **Weather grid** (`services/weather_grid.py`):
   - Checkpoints snap to 0.1° cells (about 7 mi), shared across routes.
   - A plan needing more than 300 checkpoint cells is refused with `422 too_many_checkpoints`, which asks for wider spacing. Checkpoints are never silently dropped.
   - Extra corridor cells, 25 mi either side of each route, fill the heatmap up to 380 cells in total.
6. **Budget** (`providers/rate_limit.py`): before any weather call, the plan reserves 1.15 weighted calls for each cell not already in the cache, against a 450/min and 8,000/day budget (below Open-Meteo's 600 and 10,000). If it doesn't fit, the API returns `429 weather_budget_exhausted` and makes no calls.
7. **Forecasts** (`providers/weather/open_meteo.py`):
   - Batches of up to 100 locations, `forecast_days=16`, mph and inches, UTC.
   - Each location's response is validated: units, offset, array lengths, whole and strictly increasing hours.
   - Values are indexed by timestamp. A missing hour or a broken location becomes "unknown", never zero.
8. **Sampling** (`domain/weather.py`):
   - Wind is interpolated linearly between the hours on either side of the ETA.
   - Rain (`rain + showers`) and snowfall come from the hour bucket containing the ETA.
   - Snow is never added to rain.
9. **Risk** (`domain/risk.py`): the assessment's tables, with the boundary policy documented in the module. The worst of wind, rain and snow wins. The cargo rules use the weight as entered, with a strict "greater than":
   - wind ≥ 55 mph → No Travel
   - wind 45–55 and cargo > 30,000 lb → No Travel
   - wind 35–45 and cargo > 40,000 lb → Severe
10. **Metrics and status** (`domain/recommendation.py`): per route, Severe, High, No Travel and unknown miles, plus the distance-weighted average risk over known miles. The status is the first that matches:
    - `blocked`: any known No Travel checkpoint
    - `insufficient`: more than 25% of the distance unknown
    - `partial`: some unknown
    - `complete`
11. **Ranking**:
    - Complete routes come first, then partial routes. Both are ordered by the assessment's criteria.
    - Blocked and insufficient routes appear in the ranking but are never eligible.
    - The outcome is `recommended`, `provisional` (best route has partial data), `no_safe_route` or `insufficient_data`.
    - The explanation names the criterion that decided it, with the numbers.
12. **Response** (`api/presenters.py`):
    - Route lines simplified for display.
    - Times in UTC.
    - The heatmap as 49 hourly values per grid point.

## Limits that protect the free providers

- **Valhalla:** a lock-based slot limiter, at least 1.1 s between calls. A request that would wait more than 20 s gets `503 server_busy`.
- **Photon:** 0.3 s between calls; results cached for 24 h.
- **Open-Meteo:** the weighted budget above; forecasts cached for 30 min.
- **Own API:** DRF throttles (6 plans/min, 60 searches/min per IP), a 10 KB request body limit, and 413 for larger bodies.

These limiters live in process memory. On Vercel each function instance has its own copy (see [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md#hosting)).

## Frontend layout (`frontend/src`)

| Folder | Responsibility |
|---|---|
| `config.ts` | Validates `VITE_API_BASE_URL` (absolute, https in production) and shows a configuration error screen otherwise |
| `services/` | API client: timeouts, abort, typed `ApiError`, zod-validated responses, and a readiness gate that waits for `/api/health/` before planning |
| `hooks/` | Trip planning (stale-response guard), debounced place search, server status |
| `components/` | Form with an accessible place combobox, recommendation panel, route cards (one row of up to three), checkpoint table, map, heatmap toolbar, legend |
| `utils/` | Formatting, risk colours and labels, GeoJSON builders, heatmap style expressions |

**Map** (`components/MapView.tsx`): one MapLibre instance and GeoJSON sources for routes, route labels, checkpoints, the heatmap and the truck marker.

- Every route's checkpoints are uploaded once per plan. Selecting a route changes paint, filter and sort keys only: its line and dots are drawn on top and larger, and only its checkpoints show risk letters.
- Each route has a label (name, distance, travel time) placed at the checkpoint furthest from the other routes, so labels don't overlap where routes share a road.
- Clicking a route opens its summary and selects it; clicking a checkpoint opens its forecast, per-factor risk and load rule. Popups are built from text nodes, never HTML strings.
- Selecting a row in the checkpoint table moves the map to that checkpoint and opens its popup; clicking a checkpoint on the map highlights its row.
- The heatmap controls sit in a toolbar above the map and the legend below it, so nothing covers the map or its popups.
- The heatmap source holds every hour as flat properties (`wind_mph_12`, …). Moving the slider swaps the filter and weight expressions, so it never re-uploads data.
- Points with no value for an hour are filtered out rather than drawn as calm.
- A truck marker shows where the selected route expects the truck to be at the slider's hour.
