# API

Base URL in production: `https://weather-routing-api-beta.vercel.app`. All responses are JSON. Times are ISO 8601 in UTC (`Z`).

## `GET /api/health/`

```json
{ "status": "ok", "version": "1.0.0", "cors_configured": true }
```

`cors_configured` is false when no frontend origin has been allowed, which is a deployment mistake.

## `GET /api/geocode/?q=<text>`

`q` must be 3–120 characters. Returns up to 5 places from Photon.

```json
{ "results": [{ "label": "Dallas, Texas, United States", "lat": 32.7762719, "lon": -96.7968559 }] }
```

## `POST /api/trips/plan/`

Request (body at most 10 KB):

```json
{
  "origin": { "label": "Dallas, TX", "lat": 32.7767, "lon": -96.797 },
  "destination": { "label": "Houston, TX", "lat": 29.7604, "lon": -95.3698 },
  "departure_time": "2026-12-14T08:00:00-06:00",
  "payload_weight_lb": 35000,
  "checkpoint_interval_miles": 25
}
```

| Field | Rule |
|---|---|
| `origin`, `destination` | lat −90…90, lon −180…180; at least 1 mile and at most 1,500 straight-line miles apart |
| `departure_time` | Must include a UTC offset; from 1 hour ago up to 7 days ahead |
| `payload_weight_lb` | Cargo only, 1–80,000 |
| `checkpoint_interval_miles` | 10, 25 or 50 |

Response (shortened):

```json
{
  "generated_at": "2026-12-13T18:30:00Z",
  "input": { "...": "echo of the validated request" },
  "assumptions": { "tare_weight_lb": 35000, "gross_vehicle_weight_lb": 70000, "gross_vehicle_weight_t": 31.75 },
  "notices": [{ "code": "limited_alternatives", "message": "Only 2 distinct truck routes found…" }],
  "routes": [
    {
      "id": "route-a", "name": "Route A", "source": "provider",
      "distance_miles": 239.9, "duration_minutes": 225.0, "arrival_time": "…", "eta_method": "…",
      "summary": "I 45 South", "geometry": { "type": "LineString", "coordinates": [[-96.797, 32.7767]] },
      "analysis_status": "complete",
      "metrics": { "severe_miles": 0, "high_miles": 25.0, "no_travel_miles": 0, "unknown_miles": 0, "known_miles": 239.6, "average_risk": 0.209 },
      "checkpoints": [
        {
          "seq": 0, "lat": 32.7767, "lon": -96.797, "distance_miles": 0, "represented_miles": 12.5, "eta": "…",
          "weather": { "wind_mph": 9.7, "rain_in_hr": 0.0, "snow_in_hr": 0.0, "forecast_hour": "…" },
          "wind_risk": "low", "rain_risk": "low", "snow_risk": "low", "load_adjusted_wind_risk": "low",
          "load_rule_applied": null, "final_risk": "low", "reasons": ["…"]
        }
      ]
    }
  ],
  "recommendation": {
    "status": "recommended", "route_id": "route-b", "explanation": "…",
    "ranking": [{ "route_id": "route-b", "status": "complete", "tier": 0, "eligible": true }]
  },
  "heatmap": {
    "hours": ["… 49 hourly timestamps"],
    "points": [[-96.8, 32.78]],
    "series": { "wind_mph": [[9.7, 10.1]], "rain_in_hr": [[0.0, 0.0]], "snow_in_hr": [[0.0, 0.0]] },
    "corridor_spacing_miles": 25
  }
}
```

- `source` is `provider` (returned by Valhalla) or `detour` (routed through a via-point).
- `analysis_status`: `complete`, `partial`, `insufficient`, `blocked`.
- `final_risk`: `low`, `moderate`, `high`, `severe`, `no_travel`, or `unknown` when weather is missing (`weather` is then `null`).
- `recommendation.status`: `recommended`, `provisional`, `no_safe_route`, `insufficient_data`. `route_id` is `null` for the last two.
- `heatmap.series.<variable>[point][hour]` can be `null` where no forecast exists.
- Notice codes: `limited_alternatives` (fewer than 3 routes) and `weather_unavailable` (part of the weather failed; those checkpoints are `unknown`).

## Errors

Every error has the same shape, and never includes a stack trace:

```json
{ "error": { "code": "invalid_input", "message": "Some fields are invalid.", "details": { "payload_weight_lb": ["…"] } } }
```

| Status | `code` | Meaning |
|---|---|---|
| 400 | `invalid_input` | Validation failed; `details` lists the fields |
| 413 | `payload_too_large` | Body over 10 KB |
| 422 | `no_route_found` | No truck route between the points |
| 422 | `too_many_checkpoints` | Too many weather locations at this spacing; choose a wider spacing |
| 429 | `rate_limited` | Too many requests from this client (`Retry-After` set) |
| 429 | `weather_budget_exhausted` | The app's own Open-Meteo budget is used up (`Retry-After` set) |
| 503 | `server_busy` | Routing queue too long (`Retry-After` set) |
| 503 | `routing_unavailable`, `geocoding_unavailable`, `upstream_timeout` | A provider failed or timed out |
| 500 | `internal_error` | Unexpected failure (logged on the server) |
