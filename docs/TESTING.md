# Testing

All results below are from real runs on 2026-12-13. CI (GitHub Actions) repeats the automated checks on every push, with the backend on Python 3.10 and 3.12.

## Results

| Check | Result |
|---|---|
| Backend `pytest` | 227 passed (4 live tests deselected) |
| Backend `pytest -m live` (real Valhalla, Open-Meteo, Photon) | 4 passed |
| Backend `ruff check`, `ruff format --check` | clean |
| Backend `mypy` (strict on domain, services, providers) | no issues in 24 files |
| Frontend `vitest` | 97 tests in 12 files passed |
| Frontend `oxlint --deny-warnings`, `prettier --check`, `tsc -b` | clean |
| Frontend `vite build` | succeeds |

## Backend tests (`backend/tests`)

- **unit/:**
  - Risk at, below and above every wind, rain and snow threshold.
  - Cargo rules: 30,000 vs 30,001 lb and 40,000 vs 40,001 lb, crossed with each wind edge.
  - Rain + showers summed once; snowfall never added to rain.
  - Wind interpolation, hour buckets, missing hours.
  - Tonne conversion: tare added once.
  - Checkpoint spacing, destination merge, represented miles summing to the route length.
  - ETA across midnight.
  - Every recommendation outcome and ranking tier, including blocked and insufficient routes never winning.
  - Polyline decoding, line simplification, the "doubles back" measure.
  - `pyproject.toml` and `requirements.txt` declaring the same pins.
- **providers/:** HTTP is mocked with `responses`.
  - Valhalla request body (truck costing, weight in tonnes, alternates) and parsing.
  - Open-Meteo validation: units, UTC offset, array lengths, unsorted, gappy or truncated hours, nulls, multi-location batches, `forecast_days=16`, `precipitation` not requested.
  - Photon parsing and caching.
  - Retries on 429/5xx only; timeouts mapped to `upstream_timeout`.
- **services/:**
  - Alternatives with 1, 2 and 3 provider routes; duplicate, implausible and out-and-back detours rejected; unroutable via-points; provider failure part-way; via-points alternating sides and widening after the first ring; the attempt cap; the 1.8× plausibility limit.
  - Weather grid budget and corridor spacing.
  - Trip planner: ETA-based sampling, weather partly or fully missing (partial / insufficient / blocked), the 300-cell limit making no weather calls, budget exhaustion.
  - **City pairs:** recorded Valhalla responses for Dallas → Houston, Chicago → Denver and Los Angeles → San Francisco, with metrics recomputed independently from the checkpoints.
- **api/:**
  - Response shape; 14 invalid-input cases; each error code with its status and `Retry-After`.
  - 500 without leaking details; 413 for large bodies; 405; throttling; geocoding.
  - CORS allows the configured origin and no other.
  - Production settings: missing secret key fails fast; `check --deploy` passes; Vercel hostnames are allowed.
- **concurrency/:**
  - Thread races on the Valhalla slot limiter and the weather budget, released together with a `threading.Barrier`.
  - Six simultaneous plan requests: routing calls never overlap, some requests get `503 server_busy`, and with a budget for 2.5 plans exactly two succeed and four get `429` without calling the weather service.
- **live/** (opt-in):
  - Dallas → Houston returned 1 provider route plus 2 detours.
  - Chicago → Denver returned 2 routes plus the "limited alternatives" notice.
  - Los Angeles → San Francisco returned 3 provider routes.
  - A Photon search returned results.

## Frontend tests (`frontend/src`)

- **Config:** rejects a missing, relative or non-https API URL and shows the configuration screen.
- **API client:** timeouts, network errors, error-body parsing, `Retry-After`, zod rejection of malformed responses. Readiness gate: an HTML "starting" page, then JSON, then ready; gives up after the timeout.
- **Components:**
  - Form validation and keyboard autocomplete.
  - Every recommendation outcome and route status badge, plus "Not eligible" reasons.
  - "Not assessed" shown for unknown checkpoints (never Low).
  - Table sorting and filtering.
  - Heatmap slider label, play/pause, unavailable-point count.
  - Map props, with MapLibre mocked (jsdom has no WebGL).
- **Hooks:** an earlier slow response never overwrites a newer plan; the previous plan is kept on error.
- **GeoJSON builders:** null forecast values are omitted, not written as 0.

## Manual end-to-end checks

**Local**, with Playwright against both dev servers:

- Dallas → Houston and Chicago → Denver at 10-mile spacing.
- Heatmap slider and play.
- Keyboard-only autocomplete.
- 390 px mobile layout.
- No console errors.

**Production** (https://weather-routing-web.vercel.app), 2026-12-13:

- Chicago → Denver planned through the UI, with place search, map, heatmap, recommendation and table all working. No console errors or warnings, including CSP.
- A direct API plan for Dallas → Houston returned 3 routes (provider + 2 detours), all fully assessed, with Route B recommended because Route A had 25 High-risk miles.
- CORS preflight: the frontend origin gets `Access-Control-Allow-Origin`; `https://evil.example` and the `http://` variant get none.
- An oversized body returns `413 payload_too_large`; HTTP redirects to HTTPS.
- On the static site, deep links serve the app, hashed assets are served `immutable`, the MapLibre worker (`.mjs`) is served as JavaScript, and CSP, `X-Frame-Options`, `nosniff`, `Referrer-Policy` and `Permissions-Policy` headers are present.

## Not tested

- Load beyond the concurrency tests above.
- Behaviour across several Vercel instances at once (see TECHNICAL_DECISIONS.md, Hosting).
- Browsers other than Chromium.
