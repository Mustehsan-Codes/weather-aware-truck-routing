import type { ExpressionSpecification } from 'maplibre-gl'

import type { HeatmapVariable } from '../types/api'
import { heatmapKey } from './geojson'

interface VariableMeta {
  label: string
  unit: string
  /** Values where each risk band starts: Moderate, High, Severe, No Travel. */
  thresholds: [number, number, number, number]
}

export const HEATMAP_VARIABLES: Record<HeatmapVariable, VariableMeta> = {
  wind_mph: { label: 'Wind speed', unit: 'mph', thresholds: [25, 35, 45, 55] },
  rain_in_hr: { label: 'Rain', unit: 'in/hr', thresholds: [0.1, 0.25, 0.5, 1.0] },
  snow_in_hr: { label: 'Snowfall', unit: 'in/hr', thresholds: [0.5, 1.0, 2.0, 3.0] },
}

/** Weight 0..1 keyed to the risk bands, so colour matches the PDF thresholds. */
export function heatmapWeight(variable: HeatmapVariable, hourIndex: number): ExpressionSpecification {
  const [moderate, high, severe, noTravel] = HEATMAP_VARIABLES[variable].thresholds
  return [
    'interpolate',
    ['linear'],
    ['get', heatmapKey(variable, hourIndex)],
    0,
    0,
    moderate,
    0.3,
    high,
    0.55,
    severe,
    0.8,
    noTravel,
    1,
  ]
}

/** Only points that have a value for this hour are drawn. */
export function heatmapFilter(variable: HeatmapVariable, hourIndex: number): ExpressionSpecification {
  return ['has', heatmapKey(variable, hourIndex)]
}

export const HEATMAP_COLOR: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['heatmap-density'],
  0,
  'rgba(21, 128, 61, 0)',
  0.1,
  'rgba(21, 128, 61, 0.35)',
  0.3,
  'rgba(202, 138, 4, 0.55)',
  0.55,
  'rgba(234, 88, 12, 0.65)',
  0.8,
  'rgba(220, 38, 38, 0.75)',
  1,
  'rgba(127, 29, 29, 0.85)',
]
