# Loom walkthrough (5–10 minutes)

Before recording, open https://weather-routing-api-beta.vercel.app/api/health/ once so the API is warm. Also open the repository and these files in the editor:

- `backend/trips/domain/risk.py`
- `backend/trips/domain/recommendation.py`
- `backend/trips/services/trip_planner.py`
- `backend/trips/services/alternatives.py`
- `frontend/src/components/MapView.tsx`

## 1. The problem (0:00–0:45)

- The goal: choose between truck routes by the weather the truck will actually meet, *when* it gets to each point, not the weather right now.
- Stack: React + TypeScript + MapLibre frontend; Django REST API; free providers (Valhalla truck routing, Open-Meteo, Photon, OpenFreeMap).

## 2. Live demo (0:45–4:00)

1. Open https://weather-routing-web.vercel.app and point out the "Server ready" chip.
2. Type "Dallas" and pick it with the keyboard; then "Houston". Leave a departure a few hours ahead, 25-mile spacing, 38,000 lb cargo.
3. Plan routes. Walk through:
   - **Recommendation panel:** which criterion decided it, with the numbers.
   - **Route cards** (one row under the map, in ranking order): distance, time, arrival, Severe/High miles, average risk, status. Note that B and C are labelled *detour*: Valhalla returned one route, so the app routed real detours and rejected ones that overlap too much, are implausibly long or double back.
   - **Map:** every route is labelled with its distance and time, and all routes' checkpoints are shown, with the selected route on top. Click a route line for its summary; click a checkpoint for the ETA, the forecast values, each factor's risk, and the load rule when it applies.
   - **Heatmap:** switch wind → rain → snow, drag the slider to +24 h, press play. The truck marker shows where the selected route expects the truck to be at that hour.
   - **Checkpoint table:** sort by risk, filter by level, and click a row to jump to that checkpoint on the map.
4. Change the cargo to 30,000 and then 30,001 lb on a windy day to show the load rule (or explain it from the popup).
5. Switch to 10-mile spacing on Chicago → Denver to show the density; it now finds a third route by detour.

## 3. How it works (4:00–7:30)

- **`trip_planner.py`:** validate → routes → checkpoints → ETAs → weather grid → budget check → forecasts → risk → ranking. Point out that the whole weather cost is reserved before any call.
- **`risk.py`:**
  - Thresholds straight from the brief, with the boundary policy for shared edges.
  - Cargo rules use the cargo weight; Valhalla gets the gross weight (35,000 lb tare assumption).
- **`recommendation.py`:**
  - Ranking order: Severe miles → High miles → average risk → time.
  - Blocked (No Travel) and insufficient-data routes are never recommended.
  - Missing weather is "Not assessed", never Low.
- **`MapView.tsx`:** every hour of heatmap data is uploaded once; the slider only swaps style expressions, which keeps it smooth.

## 4. Quality and limits (7:30–9:00)

- Tests:
  - 226 backend tests (risk edges, provider validation, concurrency races, recorded city pairs).
  - 97 frontend tests.
  - CI on every push.
- Provider protection: Valhalla 1 request/s limiter, Open-Meteo budget, caching, throttles.
- Honest limitations:
  - ETAs exclude breaks and traffic.
  - Forecast cells are about 7 miles.
  - On Vercel the limits are per instance. Render needed a card, so hosting moved; see TECHNICAL_DECISIONS.md.

## 5. Close (9:00–9:30)

- Where to read more: README, docs/ARCHITECTURE.md, docs/TECHNICAL_DECISIONS.md.
- What I'd do next:
  - a shared Redis store for the limits
  - hours-of-service rest stops in the ETA
  - saved trips
