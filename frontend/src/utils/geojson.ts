import type { Feature, FeatureCollection, LineString, Point } from 'geojson'

import type { Heatmap, HeatmapVariable, Route, TripPlan } from '../types/api'
import { RISK_META, ROUTE_COLORS } from './risk'

export interface RouteProperties {
  id: string
  color: string
  eligible: boolean
}

export interface CheckpointProperties {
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

export function checkpointFeatures(route: Route | null): FeatureCollection<Point, CheckpointProperties> {
  return {
    type: 'FeatureCollection',
    features: (route?.checkpoints ?? []).map((checkpoint) => {
      const meta = RISK_META[checkpoint.final_risk]
      return {
        type: 'Feature',
        id: checkpoint.seq,
        geometry: { type: 'Point', coordinates: [checkpoint.lon, checkpoint.lat] },
        properties: {
          seq: checkpoint.seq,
          risk: checkpoint.final_risk,
          letter: meta.letter,
          color: meta.color,
          textColor: checkpoint.final_risk === 'unknown' ? meta.color : meta.onColor,
          unknown: checkpoint.final_risk === 'unknown',
        },
      }
    }),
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
