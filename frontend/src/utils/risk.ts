import type { AnalysisStatus, AssessedRisk, Checkpoint, Route } from '../types/api'

interface RiskMeta {
  label: string
  letter: string
  color: string
  /** Text colour that passes WCAG AA on `color`. */
  onColor: string
  rank: number
}

// Unknown is deliberately grey and never shares a colour with Low.
export const RISK_META: Record<AssessedRisk, RiskMeta> = {
  low: { label: 'Low', letter: 'L', color: '#15803d', onColor: '#ffffff', rank: 0 },
  moderate: { label: 'Moderate', letter: 'M', color: '#ca8a04', onColor: '#111827', rank: 1 },
  high: { label: 'High', letter: 'H', color: '#ea580c', onColor: '#111827', rank: 2 },
  severe: { label: 'Severe', letter: 'S', color: '#dc2626', onColor: '#ffffff', rank: 3 },
  no_travel: { label: 'No Travel', letter: 'X', color: '#7f1d1d', onColor: '#ffffff', rank: 4 },
  unknown: { label: 'Not assessed', letter: '?', color: '#6b7280', onColor: '#ffffff', rank: -1 },
}

/** Line colours for Route A, B and C (distinct from the risk palette). */
export const ROUTE_COLORS = ['#2563eb', '#7c3aed', '#0891b2'] as const

export const RISK_ORDER: AssessedRisk[] = ['no_travel', 'severe', 'high', 'moderate', 'low', 'unknown']

interface StatusMeta {
  label: string
  tone: 'ok' | 'warn' | 'danger' | 'muted'
}

export const STATUS_META: Record<AnalysisStatus, StatusMeta> = {
  complete: { label: 'Fully assessed', tone: 'ok' },
  partial: { label: 'Partial data', tone: 'warn' },
  blocked: { label: 'Blocked: No Travel', tone: 'danger' },
  insufficient: { label: 'Insufficient data', tone: 'muted' },
}

export function formatMilesShort(miles: number): string {
  return `${miles < 10 ? miles.toFixed(1) : Math.round(miles).toLocaleString('en-US')} mi`
}

/** One sentence describing what the status means for this route. */
export function statusSummary(route: Route): string {
  const { metrics } = route
  const total = metrics.known_miles + metrics.unknown_miles
  switch (route.analysis_status) {
    case 'complete':
      return 'Fully assessed: weather checked along the whole route.'
    case 'partial':
      return `Partially assessed: ${formatMilesShort(metrics.unknown_miles)} without weather data.`
    case 'blocked':
      return `Unsafe: No Travel conditions on ${formatMilesShort(metrics.no_travel_miles)}.`
    case 'insufficient': {
      const share = total > 0 ? Math.round((metrics.unknown_miles / total) * 100) : 100
      return `Cannot be assessed: weather unavailable for ${share}% of the route.`
    }
    default: {
      const exhaustive: never = route.analysis_status
      return exhaustive
    }
  }
}

export function averageRiskLabel(average: number | null): string {
  if (average === null) return 'Not assessed'
  const levels = ['Low', 'Moderate', 'High', 'Severe', 'No Travel'] as const
  return `${average.toFixed(2)} (${levels[Math.min(4, Math.round(average))]})`
}

/**
 * The factors that raised a checkpoint above Low, from the structured risk
 * fields. Unassessed checkpoints keep the server's reason (why data is missing).
 */
export function riskFactors(checkpoint: Checkpoint): string[] {
  const { weather } = checkpoint
  if (!weather) return checkpoint.reasons
  const factors: string[] = []
  if (checkpoint.wind_risk !== 'low') {
    factors.push(`Wind ${weather.wind_mph.toFixed(1)} mph: ${RISK_META[checkpoint.wind_risk].label}`)
  }
  if (checkpoint.rain_risk !== 'low') {
    factors.push(`Rain ${weather.rain_in_hr.toFixed(2)} in/hr: ${RISK_META[checkpoint.rain_risk].label}`)
  }
  if (checkpoint.snow_risk !== 'low') {
    factors.push(`Snow ${weather.snow_in_hr.toFixed(2)} in/hr: ${RISK_META[checkpoint.snow_risk].label}`)
  }
  if (checkpoint.load_rule_applied) factors.push(checkpoint.load_rule_applied)
  return factors.length > 0 ? factors : ['All factors Low']
}
