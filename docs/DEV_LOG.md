# Development log

All times are local (UTC+5) on 2026-12-13. The budget was 16 hours of work; the actual elapsed time is below.

| Time | Work |
|---|---|
| 21:29 – 22:20 | Read the brief, checked provider terms and limits, probed Valhalla and Open-Meteo, revised the plan. Scaffolded the backend and frontend; built the domain layer (risk, checkpoints, ETA, weather sampling, ranking) with tests |
| 22:20 – 22:37 | Valhalla, Open-Meteo and Photon adapters with rate limiting; detour alternatives; trip planner; API endpoint with validation, error mapping and concurrency tests |
| 22:37 – 23:00 | Frontend: API client with readiness gate, form, route cards, checkpoint table, map with heatmap and slider. Local end-to-end testing found two issues, both fixed: an out-and-back detour, and table notes overflowing on mobile |
| 23:00 – 23:35 | Deployment. Render, then Hugging Face Docker Spaces, turned out to need a card or a paid plan; moved to Vercel. One build fix (dependencies in `pyproject.toml`). Production checks |
| 23:35 – 23:45 | Documentation |
| 23:45 – 00:25 | Review against the brief found three gaps: a third route was not always found, and only the selected route's checkpoints and no route summaries were on the map. Fixed all three. UI pass from review feedback: heatmap controls and legend moved off the map, route cards in one row, checkpoint rows linked to the map. Checked production data against Open-Meteo and the brief with an independent script, which found a 0.1% mileage mismatch (fixed). Docs updated |

Total: about 2 h 55 min of elapsed time, well inside the 16-hour budget.

## Notes on the history

- The first six commits all show 22:20. Their author was corrected to the GitHub no-reply address with a rebase before the first push, which also reset their commit times. The work itself happened between 21:29 and 22:20.
- The deployment commits record the hosting changes in the order they happened, including the two hosts that were dropped.
