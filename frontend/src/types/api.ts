/**
 * Runtime schemas for every API response (contract: docs/API.md).
 * Responses are parsed, never cast, so a backend change fails loudly here.
 */
import { z } from 'zod'

export const RISK_LEVELS = ['low', 'moderate', 'high', 'severe', 'no_travel'] as const
export const riskLevelSchema = z.enum(RISK_LEVELS)
export const assessedRiskSchema = z.enum([...RISK_LEVELS, 'unknown'])
export const analysisStatusSchema = z.enum(['complete', 'partial', 'blocked', 'insufficient'])
export const recommendationStatusSchema = z.enum([
  'recommended',
  'provisional',
  'no_safe_route',
  'insufficient_data',
])

const isoTime = z.iso.datetime({ offset: true })
const latitude = z.number().min(-90).max(90)
const longitude = z.number().min(-180).max(180)
const nonNegative = z.number().nonnegative()

export const placeSchema = z.object({ label: z.string(), lat: latitude, lon: longitude })

export const checkpointSchema = z.object({
  seq: z.number().int().nonnegative(),
  lat: latitude,
  lon: longitude,
  distance_miles: nonNegative,
  represented_miles: nonNegative,
  eta: isoTime,
  weather: z
    .object({
      wind_mph: nonNegative,
      rain_in_hr: nonNegative,
      snow_in_hr: nonNegative,
      forecast_hour: isoTime,
    })
    .nullable(),
  wind_risk: assessedRiskSchema,
  rain_risk: assessedRiskSchema,
  snow_risk: assessedRiskSchema,
  load_adjusted_wind_risk: assessedRiskSchema,
  load_rule_applied: z.string().nullable(),
  final_risk: assessedRiskSchema,
  reasons: z.array(z.string()),
})

export const routeSchema = z.object({
  id: z.string(),
  name: z.string(),
  source: z.enum(['provider', 'detour']),
  distance_miles: nonNegative,
  duration_minutes: nonNegative,
  arrival_time: isoTime,
  eta_method: z.enum(['maneuver', 'average_speed']),
  summary: z.string(),
  geometry: z.object({
    type: z.literal('LineString'),
    coordinates: z.array(z.tuple([longitude, latitude])).min(2),
  }),
  analysis_status: analysisStatusSchema,
  metrics: z.object({
    severe_miles: nonNegative,
    high_miles: nonNegative,
    no_travel_miles: nonNegative,
    unknown_miles: nonNegative,
    known_miles: nonNegative,
    average_risk: z.number().min(0).max(4).nullable(),
  }),
  checkpoints: z.array(checkpointSchema).min(1),
})

const heatmapSeries = z.array(z.array(nonNegative.nullable()))

export const heatmapSchema = z
  .object({
    hours: z.array(isoTime).min(1),
    points: z.array(z.tuple([longitude, latitude])),
    series: z.object({ wind_mph: heatmapSeries, rain_in_hr: heatmapSeries, snow_in_hr: heatmapSeries }),
    corridor_spacing_miles: nonNegative.nullable(),
  })
  .superRefine((heatmap, ctx) => {
    for (const [name, rows] of Object.entries(heatmap.series)) {
      const consistent =
        rows.length === heatmap.points.length && rows.every((row) => row.length === heatmap.hours.length)
      if (!consistent) {
        ctx.addIssue({ code: 'custom', message: `heatmap series ${name} does not match points × hours` })
      }
    }
  })

export const tripPlanSchema = z.object({
  generated_at: isoTime,
  input: z.object({
    origin: placeSchema,
    destination: placeSchema,
    departure_time: isoTime,
    payload_weight_lb: z.number().positive(),
    checkpoint_interval_miles: z.number().positive(),
  }),
  assumptions: z.object({
    tare_weight_lb: z.number().positive(),
    gross_vehicle_weight_lb: z.number().positive(),
    gross_vehicle_weight_t: z.number().positive(),
  }),
  notices: z.array(z.object({ code: z.string(), message: z.string() })),
  routes: z.array(routeSchema).min(1).max(3),
  recommendation: z.object({
    status: recommendationStatusSchema,
    route_id: z.string().nullable(),
    explanation: z.string(),
    ranking: z.array(
      z.object({
        route_id: z.string(),
        status: analysisStatusSchema,
        tier: z.number().int(),
        eligible: z.boolean(),
      }),
    ),
  }),
  heatmap: heatmapSchema,
})

export const geocodeResponseSchema = z.object({ results: z.array(placeSchema) })
export const healthSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  cors_configured: z.boolean(),
})
export const apiErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
})

export type RiskLevel = z.infer<typeof riskLevelSchema>
export type AssessedRisk = z.infer<typeof assessedRiskSchema>
export type AnalysisStatus = z.infer<typeof analysisStatusSchema>
export type RecommendationStatus = z.infer<typeof recommendationStatusSchema>
export type Place = z.infer<typeof placeSchema>
export type Checkpoint = z.infer<typeof checkpointSchema>
export type Route = z.infer<typeof routeSchema>
export type Heatmap = z.infer<typeof heatmapSchema>
export type TripPlan = z.infer<typeof tripPlanSchema>
export type HeatmapVariable = keyof Heatmap['series']

export interface PlanTripRequest {
  origin: Place
  destination: Place
  departure_time: string
  payload_weight_lb: number
  checkpoint_interval_miles: 10 | 25 | 50
}
