import { Clock, Flag, Route as RouteIcon } from 'lucide-react'

import type { Route, TripPlan } from '../types/api'
import { formatDateTime, formatDuration, formatMiles } from '../utils/format'
import { averageRiskLabel, ROUTE_COLORS, statusSummary } from '../utils/risk'
import { StatusBadge } from './RiskBadge'

interface RouteCardsProps {
  plan: TripPlan
  selectedId: string
  onSelect: (routeId: string) => void
}

function ineligibleReason(route: Route): string | null {
  if (route.analysis_status === 'blocked') return 'Not eligible: crosses No Travel conditions'
  if (route.analysis_status === 'insufficient') return 'Not eligible: too little weather data'
  return null
}

/** Route cards in ranking order; the order matches the recommendation logic. */
export function RouteCards({ plan, selectedId, onSelect }: RouteCardsProps) {
  const order = new Map(plan.recommendation.ranking.map((entry, index) => [entry.route_id, index]))
  const routes = [...plan.routes].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
  const colorIndex = new Map(plan.routes.map((route, index) => [route.id, index]))

  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-3" aria-label="Route options">
      {routes.map((route, rank) => {
        const selected = route.id === selectedId
        const recommended = route.id === plan.recommendation.route_id
        const notEligible = ineligibleReason(route)
        const color = ROUTE_COLORS[colorIndex.get(route.id) ?? 0]
        return (
          <li key={route.id} className="min-w-0">
            <button
              type="button"
              aria-pressed={selected}
              onClick={() => onSelect(route.id)}
              style={{ borderTopColor: color }}
              className={`flex h-full w-full flex-col rounded-lg border border-t-4 bg-white p-3 text-left shadow-sm transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                selected ? 'border-sky-500 ring-2 ring-sky-500/40' : 'border-slate-200'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-lg font-semibold">{route.name}</span>
                <StatusBadge status={route.analysis_status} />
                {recommended && (
                  <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">
                    {plan.recommendation.status === 'provisional' ? 'Provisional pick' : 'Recommended'}
                  </span>
                )}
                {route.source === 'detour' && (
                  <span
                    className="rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-700"
                    title="A real route forced through an alternative corridor because the routing engine returned fewer than three options."
                  >
                    Detour alternative
                  </span>
                )}
                <span
                  className="ml-auto text-xs text-slate-500"
                  title="Position in the recommendation ranking"
                >
                  #{rank + 1} of {routes.length}
                </span>
              </div>
              {route.summary && <p className="mt-1 truncate text-xs text-slate-500">via {route.summary}</p>}
              <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-1 text-xs">
                <div className="flex items-center gap-1">
                  <RouteIcon aria-hidden className="h-3.5 w-3.5 text-slate-400" />
                  <dt className="sr-only">Distance</dt>
                  <dd>{formatMiles(route.distance_miles)}</dd>
                </div>
                <div className="flex items-center gap-1">
                  <Clock aria-hidden className="h-3.5 w-3.5 text-slate-400" />
                  <dt className="sr-only">Driving time</dt>
                  <dd>{formatDuration(route.duration_minutes)}</dd>
                </div>
                <div className="flex items-center gap-1">
                  <Flag aria-hidden className="h-3.5 w-3.5 text-slate-400" />
                  <dt className="sr-only">Arrival</dt>
                  <dd>{formatDateTime(route.arrival_time)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Severe</dt>
                  <dd className="font-medium">{formatMiles(route.metrics.severe_miles)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">High</dt>
                  <dd className="font-medium">{formatMiles(route.metrics.high_miles)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Avg risk</dt>
                  <dd className="font-medium">{averageRiskLabel(route.metrics.average_risk)}</dd>
                </div>
              </dl>
              <p className="mt-auto pt-2 text-xs text-slate-600">{statusSummary(route)}</p>
              {notEligible && <p className="mt-1 text-xs font-semibold text-red-800">{notEligible}</p>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}
