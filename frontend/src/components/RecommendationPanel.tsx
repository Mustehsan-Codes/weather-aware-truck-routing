import { CircleCheck, CircleHelp, OctagonX, TriangleAlert } from 'lucide-react'
import type { ReactNode } from 'react'

import type { TripPlan } from '../types/api'
import { formatMilesShort } from '../utils/risk'

export function RecommendationPanel({ plan }: { plan: TripPlan }) {
  const { recommendation, routes } = plan
  const chosen = routes.find((route) => route.id === recommendation.route_id)

  switch (recommendation.status) {
    case 'recommended':
      return (
        <Panel
          tone="border-emerald-300 bg-emerald-50 text-emerald-950"
          icon={<CircleCheck aria-hidden className="h-5 w-5 text-emerald-700" />}
          title={`Recommended: ${chosen?.name ?? ''}`}
        >
          {recommendation.explanation}
        </Panel>
      )
    case 'provisional':
      return (
        <Panel
          tone="border-amber-300 bg-amber-50 text-amber-950"
          icon={<TriangleAlert aria-hidden className="h-5 w-5 text-amber-700" />}
          title={`Provisional pick: ${chosen?.name ?? ''}`}
        >
          <p className="font-medium">
            Based on partial weather data. {formatMilesShort(chosen?.metrics.unknown_miles ?? 0)} could not be
            assessed; re-check before departure.
          </p>
          <p className="mt-1">{recommendation.explanation}</p>
        </Panel>
      )
    case 'no_safe_route':
      return (
        <Panel
          tone="border-red-300 bg-red-50 text-red-950"
          icon={<OctagonX aria-hidden className="h-5 w-5 text-red-700" />}
          title="No safe route"
        >
          <p className="font-medium">
            Every option crosses No Travel conditions. Consider a later departure.
          </p>
          <p className="mt-1">{recommendation.explanation}</p>
        </Panel>
      )
    case 'insufficient_data':
      return (
        <Panel
          tone="border-slate-300 bg-slate-100 text-slate-900"
          icon={<CircleHelp aria-hidden className="h-5 w-5 text-slate-600" />}
          title="No route can be recommended"
        >
          <p className="font-medium">Weather data could not be retrieved for enough of these routes.</p>
          <p className="mt-1">{recommendation.explanation}</p>
        </Panel>
      )
    default: {
      const exhaustive: never = recommendation.status
      return exhaustive
    }
  }
}

function Panel({
  tone,
  icon,
  title,
  children,
}: {
  tone: string
  icon: ReactNode
  title: string
  children: ReactNode
}) {
  return (
    <section aria-labelledby="recommendation-title" className={`rounded-lg border p-3 text-sm ${tone}`}>
      <h2 id="recommendation-title" className="mb-1 flex items-center gap-2 text-base font-semibold">
        {icon}
        {title}
      </h2>
      <div>{children}</div>
    </section>
  )
}
