import { useState } from 'react'

import { CheckpointTable } from './components/CheckpointTable'
import { HeatmapControls, type HeatmapSettings } from './components/HeatmapControls'
import { MapLegend } from './components/MapLegend'
import { MapView } from './components/MapView'
import { RecommendationPanel } from './components/RecommendationPanel'
import { RouteCards } from './components/RouteCards'
import { ErrorBanner, Notices, ServerStatusChip } from './components/StatusMessages'
import { TripForm } from './components/TripForm'
import { useApiClient } from './hooks/apiClientContext'
import { useServerStatus } from './hooks/useServerStatus'
import { useTripPlan } from './hooks/useTripPlan'
import type { TripPlan } from './types/api'
import { formatPounds } from './utils/format'
import { ROUTE_COLORS } from './utils/risk'

function initialRouteId(plan: TripPlan): string {
  return plan.recommendation.route_id ?? plan.recommendation.ranking[0]?.route_id ?? plan.routes[0]?.id ?? ''
}

export default function App() {
  const client = useApiClient()
  const server = useServerStatus(client.readiness)
  const { state, submit } = useTripPlan(client)
  const plan = state.status === 'success' ? state.plan : state.status === 'idle' ? null : state.previous
  const [selection, setSelection] = useState<{ plan: TripPlan; routeId: string } | null>(null)
  const selectedId = plan && selection?.plan === plan ? selection.routeId : plan ? initialRouteId(plan) : ''
  const selectedRoute = plan?.routes.find((route) => route.id === selectedId) ?? null
  const [heatmap, setHeatmap] = useState<HeatmapSettings>({
    visible: true,
    variable: 'wind_mph',
    hourIndex: 0,
    playing: false,
  })
  const selectRoute = (routeId: string) => {
    if (plan) setSelection({ plan, routeId })
  }

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-navy-900 px-4 py-3 text-white">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">RouteWise Weather</h1>
          <p className="text-xs text-slate-300">Weather-aware truck route planning</p>
        </div>
        <ServerStatusChip state={server.state} onRetry={server.retry} />
      </header>

      <div className="mx-auto grid w-full max-w-[1600px] flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-[400px_minmax(0,1fr)]">
        <aside className="space-y-4" aria-label="Trip planner">
          <section aria-labelledby="trip-heading" className="rounded-lg bg-white p-4 shadow-sm">
            <h2 id="trip-heading" className="mb-3 text-base font-semibold">
              Trip details
            </h2>
            <TripForm onSubmit={submit} busy={state.status === 'loading'} />
          </section>

          <div aria-live="polite" aria-busy={state.status === 'loading'} className="space-y-3">
            {state.status === 'loading' && (
              <p className="rounded-md bg-white p-3 text-sm text-slate-600 shadow-sm">
                Finding truck routes and checking the weather at each checkpoint…
              </p>
            )}
            {state.status === 'error' && <ErrorBanner error={state.error} />}
            {plan && (
              <>
                <Notices notices={plan.notices} />
                <RecommendationPanel plan={plan} />
                <RouteCards plan={plan} selectedId={selectedId} onSelect={selectRoute} />
                <p className="text-xs text-slate-500">
                  Load rules use the cargo weight ({formatPounds(plan.input.payload_weight_lb)}). Routing
                  assumes a gross vehicle weight of {formatPounds(plan.assumptions.gross_vehicle_weight_lb)}{' '}
                  (cargo plus an assumed {formatPounds(plan.assumptions.tare_weight_lb)} tractor and trailer).
                </p>
              </>
            )}
          </div>
        </aside>

        <main className="min-w-0 space-y-4">
          <section
            aria-label="Map of routes, risk-coded checkpoints and the weather heatmap"
            className="relative h-[60vh] min-h-96 overflow-hidden rounded-lg bg-slate-200 shadow-sm lg:h-[68vh]"
          >
            <MapView
              plan={plan}
              selectedRoute={selectedRoute}
              heatmap={heatmap}
              onSelectRoute={selectRoute}
            />
            {plan && (
              <div className="absolute top-2 left-2 right-12 sm:right-auto">
                <HeatmapControls heatmap={plan.heatmap} settings={heatmap} onChange={setHeatmap} />
              </div>
            )}
            <div className="absolute right-12 bottom-8 left-2 hidden sm:flex sm:justify-end">
              <MapLegend
                routes={(plan?.routes ?? []).map((route, index) => ({
                  name: route.name,
                  color: ROUTE_COLORS[index] ?? '#2563eb',
                }))}
              />
            </div>
          </section>
          {selectedRoute ? (
            <CheckpointTable key={selectedRoute.id} route={selectedRoute} />
          ) : (
            <section className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
              Enter a trip to compare up to three truck routes by weather risk along the way.
            </section>
          )}
        </main>
      </div>
    </div>
  )
}
