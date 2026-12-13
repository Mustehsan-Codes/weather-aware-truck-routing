# Technical decisions

## Providers

| Need | Choice | Why |
|---|---|---|
| Routing | Valhalla public server, `costing: truck` | Free, no key, and truck-aware: takes the vehicle weight and avoids weight-restricted roads. OSRM's demo server only does cars. |
| Weather | Open-Meteo `/v1/forecast` | Free, no key, hourly wind, rain, showers and snowfall for up to 16 days, many locations per request. |
| Place search | Photon (komoot), through the backend | Built for type-ahead. Nominatim's usage policy forbids autocomplete. |
| Basemap | OpenFreeMap "positron" style | Free vector tiles, no key. |

**Open-Meteo eligibility.** The free tier is for non-commercial use. This is an unpaid, ad-free assessment prototype, so it fits the published examples ("non-profit websites or apps that do not have subscriptions or advertising", "evaluation and prototyping"). A commercial deployment would need an API subscription.

## Truck weight

- The user enters the **cargo weight**, because the assessment's load rules refer to the load ("over 30,000 lb").
- Valhalla wants the **whole vehicle's** weight in tonnes. `domain/vehicle.py` adds an assumed tare of 35,000 lb (tractor plus empty 53 ft trailer; guides quote 28,000–35,000 lb, and the upper end is the cautious choice), then converts to metric tonnes.
- Example: 40,000 lb cargo → 75,000 lb → 34.02 t.
- The assumption is echoed in every response (`assumptions`) and noted in the UI.

## Risk boundaries

The assessment's tables share edge values (rain "0.10–0.25" and "0.25–0.50").

- Each band includes its lower edge, so a shared value goes to the more severe band.
- Rain becomes No Travel only *above* 1.00 in/hr and snow only *above* 3.0 in/hr, as written.
- Rain intensity is `rain + showers`. Snowfall is classified on its own and never added to rain.

## Missing weather is never "safe"

A checkpoint without a forecast is `unknown`, shown in grey as "Not assessed". It counts toward `unknown_miles`, not toward the average risk.

- More than 25% unknown → the route is `insufficient` and can't be recommended.
- Some unknown → `partial`. Such a route can only be a *provisional* recommendation, and the UI shows a warning.
- On the heatmap, missing points are hidden for that hour, not drawn as calm.

## Alternative routes

Valhalla often returns fewer alternates than requested (one route for Dallas → Houston, for example). The app then routes real detours through via-points and keeps only distinct, plausible ones that don't double back on themselves (thresholds in [ARCHITECTURE.md](ARCHITECTURE.md)).

- The "double back" check was added after testing showed a detour making a short out-and-back spur to reach its via-point.
- Detours are labelled as such in the API and the UI.
- The first version tried four wide via-points and often stopped at two routes (Chicago → Denver, for example): wide detours on long trips went over the public server's 1,500 km limit for via routes. Trying near offsets first, then wider ones, at three positions along the route, gave three routes for each of six test pairs in live runs (Chicago → Denver, Dallas → Houston, Seattle → Portland, Denver → Salt Lake City, Miami → Orlando, Kansas City → St. Louis).
- Because the ranking follows the brief strictly (average risk before travel time), a detour can be recommended over a much faster route when its average risk is slightly lower. For New York → Chicago in one run, a detour almost 4 hours longer won on 0.00 vs 0.03 average risk, and the recommendation text says so with both numbers.
- If three distinct routes can't be found, the app shows fewer, with a notice.

## Checkpoint limit instead of silent thinning

At 10-mile spacing a long trip can need hundreds of weather locations. Rather than drop checkpoints, the API refuses plans needing more than 300 checkpoint cells (`422 too_many_checkpoints`) and asks for wider spacing. Only the extra heatmap corridor points shrink to fit the budget.

## Weather call budget

- Open-Meteo's published limits are 600 calls/min and 10,000/day per IP, and requests covering more than two weeks count as more than one call.
- The app requests 16 days, so it counts each location as **1.15 calls**. That figure is our own conservative estimate (16/14, rounded up); the provider doesn't publish a formula.
- It caps itself at 450/min and 8,000/day. A plan reserves its whole cost up front under a lock, so concurrent plans can't overshoot.

## Hosting

The plan was Render: a free static site plus a free Python web service. At deploy time Render asked for a payment card before creating any service, even free ones. The brief required zero cost and no card, so no card was entered and two alternatives were checked:

- **Hugging Face Spaces:** on a free account, Docker Spaces are marked as paid.
- **PythonAnywhere free tier:** outbound traffic is limited to an allowlist, which doesn't include the Valhalla server.

The app is deployed on **Vercel's Hobby plan**, which needed no card. The API is a Python function (Django detected from `manage.py`); the frontend is a static Vite build with security headers and a CSP (`frontend/vercel.json`).

**Trade-off.** On a long-running server the rate limiters, cache and weather budget are shared by every request in one process. On Vercel they are shared only within one function instance.

- At demo traffic one instance serves everything.
- Under heavy load Vercel can start more instances, and each would apply the limits separately.
- The fix is a shared store (Redis or Vercel KV) behind the existing limiter interface. It isn't built because it would add a paid or account-bound dependency.

The Django side keeps its production protections:

- secret key required
- HTTPS redirect and HSTS
- exact-origin CORS allowlist (https only)
- 10 KB request bodies

## Persistence

Nothing is stored. Django uses an in-memory SQLite database only so that its system checks and test runner work, and there are no models. Saving trip history would need a real database and a model.

## Tooling deviations from the plan

- **oxlint instead of ESLint** for the frontend: the Vite template now ships it. Its React, jsx-a11y and Vitest plugins cover the same rules, much faster.
- **No shadcn/ui:** the UI needed only a few simple controls, built directly with Tailwind and native elements (native `<select>`, `<input type="range">`), which keeps keyboard and screen-reader behaviour standard.

## Known limitations

- **No uptime guarantee from the community services** (Valhalla, Photon, OpenFreeMap). Open-Meteo may throttle a shared IP earlier than our budget allows. Failures surface as clear errors or "Not assessed" checkpoints; nothing is invented.
- **Serverless limits:** the rate limits apply per Vercel instance (see Hosting).
- **ETAs exclude** rest breaks, hours-of-service rules, traffic and weather slowdowns. Forecasts are hourly and snapped to ~7-mile cells.
- **Trip size:** straight-line trips over 1,500 miles are refused, and very long trips at 10-mile spacing can hit the 300-cell checkpoint limit.
- **Assumptions:** the 35,000 lb tare, and reading Valhalla's `weight` ("tons") as metric tonnes.
- **Departures** are limited to the next 7 days, so the trip and the 48-hour heatmap stay inside the 16-day forecast.
