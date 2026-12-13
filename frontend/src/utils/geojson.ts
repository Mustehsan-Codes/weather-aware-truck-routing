import type { Feature, FeatureCollection, LineString, Point } from 'geojson'

import type { Heatmap, HeatmapVariable, Route, TripPlan } from '../types/api'
import { formatDuration } from './format'
import { formatMilesShort, RISK_META, ROUTE_COLORS } from './risk'

export interface RouteProperties {
  id: string
  color: string
  eligible: boolean
}

export interface RouteLabelProperties {
  id: string
  color: string
  /** Two lines, e.g. "Route A\n240 mi · 3 h 45 min". */
  label: string
}

export interface CheckpointProperties {
  routeId: string
  seq: number
  risk: string
  letter: string
  color: string
  textColor: string
  unknown: boolean
}

export function routeFeatures(plan: TripPlan): FeatureCollection<LineString, RouteProperties> {
  const eligible = new Map(plan.recommendation.ranking.map((entry) => [entry.route_id, entry.eligible]))
  return {
    type: 'FeatureCollection',
    features: plan.routes.map((route, index) => ({
      type: 'Feature',
      id: index,
      geometry: { type: 'LineString', coordinates: route.geometry.coordinates },
      properties: {
        id: route.id,
        color: ROUTE_COLORS[index] ?? '#2563eb',
        eligible: eligible.get(route.id) ?? false,
      },
    })),
  }
}

/**
 * One summary label per route, placed at the checkpoint (in the middle 60% of
 * the route) that lies furthest from the other routes, so labels sit where
 * the lines are apart instead of stacking on a shared highway.
 */
export function routeLabelFeatures(plan: TripPlan): FeatureCollection<Point, RouteLabelProperties> {
  const squaredDistance = (a: [number, number], b: [number, number]) => {
    const dx = (a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180)
    const dy = a[1] - b[1]
    return dx * dx + dy * dy
  }
  return {
    type: 'FeatureCollection',
    features: plan.routes.flatMap((route, index): Feature<Point, RouteLabelProperties>[] => {
      const points = route.checkpoints.map((c): [number, number] => [c.lon, c.lat])
      if (points.length === 0) return []
      const others = plan.routes
        .filter((other) => other.id !== route.id)
        .flatMap((other) => other.checkpoints.map((c): [number, number] => [c.lon, c.lat]))
      const from = Math.floor(points.length * 0.2)
      const to = Math.max(from + 1, Math.ceil(points.length * 0.8))
      let best = points[Math.floor(points.length / 2)] ?? points[0]
      let bestGap = -1
      for (const point of points.slice(from, to)) {
        const gap = others.length ? Math.min(...others.map((other) => squaredDistance(point, other))) : 0
        if (gap > bestGap) {
          bestGap = gap
          best = point
        }
      }
      return [
        {
          type: 'Feature',
          id: index,
          geometry: { type: 'Point', coordinates: best ?? points[0] ?? [0, 0] },
          properties: {
            id: route.id,
            color: ROUTE_COLORS[index] ?? '#2563eb',
            label: `${route.name}\n${formatMilesShort(route.distance_miles)} · ${formatDuration(route.duration_minutes)}`,
          },
        },
      ]
    }),
  }
}

/**
 * Checkpoints of every route, tagged with their route. The map styles the
 * selected route's checkpoints from this one upload, so changing the
 * selection never re-uploads data.
 */
export function checkpointFeatures(plan: TripPlan | null): FeatureCollection<Point, CheckpointProperties> {
  return {
    type: 'FeatureCollection',
    features: (plan?.routes ?? []).flatMap((route, routeIndex) =>
      route.checkpoints.map((checkpoint): Feature<Point, CheckpointProperties> => {
        const meta = RISK_META[checkpoint.final_risk]
        return {
          type: 'Feature',
          id: routeIndex * 100_000 + checkpoint.seq,
          geometry: { type: 'Point', coordinates: [checkpoint.lon, checkpoint.lat] },
          properties: {
            routeId: route.id,
            seq: checkpoint.seq,
            risk: checkpoint.final_risk,
            letter: meta.letter,
            color: meta.color,
            textColor: checkpoint.final_risk === 'unknown' ? meta.color : meta.onColor,
            unknown: checkpoint.final_risk === 'unknown',
          },
        }
      }),
    ),
  }
}

/** Property key holding a variable's value at an hour index, e.g. "wind_mph_12". */
export const heatmapKey = (variable: HeatmapVariable, hourIndex: number) => `${variable}_${hourIndex}`

/**
 * One point per weather cell with every hour flattened into properties, so
 * the slider only changes paint expressions and never re-uploads data.
 * Missing values are left out (not written as 0), so they can't look calm.
 */
export function heatmapFeatures(heatmap: Heatmap): FeatureCollection<Point, Record<string, number>> {
  const variables = Object.keys(heatmap.series) as HeatmapVariable[]
  return {
    type: 'FeatureCollection',
    features: heatmap.points.map((coordinates, pointIndex): Feature<Point, Record<string, number>> => {
      const properties: Record<string, number> = {}
      for (const variable of variables) {
        heatmap.series[variable][pointIndex]?.forEach((value, hourIndex) => {
          if (value !== null) properties[heatmapKey(variable, hourIndex)] = value
        })
      }
      return { type: 'Feature', geometry: { type: 'Point', coordinates }, properties }
    }),
  }
}

export function unavailablePointCount(
  heatmap: Heatmap,
  variable: HeatmapVariable,
  hourIndex: number,
): number {
  return heatmap.series[variable].filter((row) => row[hourIndex] === null || row[hourIndex] === undefined)
    .length
}

/**
 * Where the truck would be at `time` on this route, interpolated between
 * checkpoint ETAs. Null before departure or after arrival.
 */
export function positionAt(route: Route, time: number): [number, number] | null {
  const points = route.checkpoints
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    if (!a || !b) continue
    const start = Date.parse(a.eta)
    const end = Date.parse(b.eta)
    if (time >= start && time <= end) {
      const fraction = end === start ? 0 : (time - start) / (end - start)
      return [a.lon + (b.lon - a.lon) * fraction, a.lat + (b.lat - a.lat) * fraction]
    }
  }
  return null
}

export function boundsOf(plan: TripPlan): [[number, number], [number, number]] {
  let west = Infinity
  let south = Infinity
  let east = -Infinity
  let north = -Infinity
  for (const route of plan.routes) {
    for (const [lon, lat] of route.geometry.coordinates) {
      west = Math.min(west, lon)
      east = Math.max(east, lon)
      south = Math.min(south, lat)
      north = Math.max(north, lat)
    }
  }
  return [
    [west, south],
    [east, north],
  ]
}
