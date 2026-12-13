import type { AnalysisStatus, AssessedRisk, Checkpoint, Route, TripPlan } from '../types/api'

const T0 = Date.parse('2026-12-14T14:00:00Z')
const iso = (offsetMinutes: number) => new Date(T0 + offsetMinutes * 60_000).toISOString()

export function makeCheckpoint(
  seq: number,
  risk: AssessedRisk = 'low',
  overrides: Partial<Checkpoint> = {},
): Checkpoint {
  const unknown = risk === 'unknown'
  return {
    seq,
    lat: 32.7 - seq * 0.3,
    lon: -96.8 + seq * 0.15,
    distance_miles: seq * 25,
    represented_miles: seq === 0 ? 12.5 : 25,
    eta: iso(seq * 25),
    weather: unknown
      ? null
      : { wind_mph: 12, rain_in_hr: 0, snow_in_hr: 0, forecast_hour: iso(seq * 25 + 60) },
    wind_risk: unknown ? 'unknown' : risk,
    rain_risk: unknown ? 'unknown' : 'low',
    snow_risk: unknown ? 'unknown' : 'low',
    load_adjusted_wind_risk: unknown ? 'unknown' : risk,
    load_rule_applied: null,
    final_risk: risk,
    reasons: unknown ? ['Weather service data unavailable for this location'] : [`Wind ${risk}`],
    ...overrides,
  }
}

export function makeRoute(
  id: string,
  status: AnalysisStatus = 'complete',
  overrides: Partial<Route> = {},
): Route {
  const letter = id.slice(-1).toUpperCase()
  return {
    id,
    name: `Route ${letter}`,
    source: 'provider',
    distance_miles: 240,
    duration_minutes: 230,
    arrival_time: iso(230),
    eta_method: 'maneuver',
    summary: 'I-45',
    geometry: {
      type: 'LineString',
      coordinates: [
        [-96.8, 32.78],
        [-95.37, 29.76],
      ],
    },
    analysis_status: status,
    metrics: {
      severe_miles: 0,
      high_miles: 0,
      no_travel_miles: status === 'blocked' ? 25 : 0,
      unknown_miles: status === 'partial' ? 25 : status === 'insufficient' ? 150 : 0,
      known_miles: status === 'insufficient' ? 90 : status === 'partial' ? 215 : 240,
      average_risk: status === 'insufficient' ? 0.2 : 0.4,
    },
    checkpoints: [makeCheckpoint(0), makeCheckpoint(1, 'moderate'), makeCheckpoint(2, 'unknown')],
    ...overrides,
  }
}

export function makePlan(overrides: Partial<TripPlan> = {}): TripPlan {
  const routes = overrides.routes ?? [makeRoute('route-a'), makeRoute('route-b', 'partial')]
  return {
    generated_at: iso(-5),
    input: {
      origin: { label: 'Dallas, TX', lat: 32.78, lon: -96.8 },
      destination: { label: 'Houston, TX', lat: 29.76, lon: -95.37 },
      departure_time: iso(0),
      payload_weight_lb: 38_000,
      checkpoint_interval_miles: 25,
    },
    assumptions: { tare_weight_lb: 35_000, gross_vehicle_weight_lb: 73_000, gross_vehicle_weight_t: 33.11 },
    notices: [],
    routes,
    recommendation: {
      status: 'recommended',
      route_id: 'route-a',
      explanation: 'Route A is recommended: fewest Severe miles.',
      ranking: routes.map((route, index) => ({
        route_id: route.id,
        status: route.analysis_status,
        tier: index,
        eligible: route.analysis_status === 'complete' || route.analysis_status === 'partial',
      })),
    },
    heatmap: {
      hours: [iso(0), iso(60), iso(120)],
      points: [
        [-96.8, 32.8],
        [-95.4, 29.8],
      ],
      series: {
        wind_mph: [
          [10, 12, 14],
          [null, null, null],
        ],
        rain_in_hr: [
          [0, 0.1, 0.2],
          [null, null, null],
        ],
        snow_in_hr: [
          [0, 0, 0],
          [null, null, null],
        ],
      },
      corridor_spacing_miles: 25,
    },
    ...overrides,
  }
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  })
}
