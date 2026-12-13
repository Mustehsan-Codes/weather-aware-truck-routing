import { Loader2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { CheckpointTable } from './components/CheckpointTable'
import { HeatmapControls, type HeatmapSettings } from './components/HeatmapControls'
import { MapLegend } from './components/MapLegend'
import { MapView, type CheckpointRef } from './components/MapView'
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
  const loading = state.status === 'loading'
  const mapSectionRef = useRef<HTMLElement>(null)
  // The checkpoint picked in the table or on the map; `fromTable` decides whether the map flies to it.
  const [picked, setCheckpoint] = useState<(CheckpointRef & { plan: TripPlan; fromTable: boolean }) | null>(
    null,
  )
  const checkpoint = picked?.plan === plan ? picked : null
  const showCheckpoint = (seq: number) => {
    if (!plan || !selectedRoute) return
    setCheckpoint({ plan, routeId: selectedRoute.id, seq, fromTable: true })
    mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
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

      <div className="mx-auto w-full max-w-[1600px] flex-1 space-y-4 p-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[400px_minmax(0,1fr)]">
          <aside className="space-y-4" aria-label="Trip planner">
            <section aria-labelledby="trip-heading" className="rounded-lg bg-white p-4 shadow-sm">
              <h2 id="trip-heading" className="mb-3 text-base font-semibold">
                Trip details
              </h2>
              <TripForm onSubmit={submit} busy={loading} />
            </section>

            <div aria-live="polite" aria-busy={loading} className="space-y-3">
              {loading && (
                <p className="rounded-md bg-white p-3 text-sm text-slate-600 shadow-sm">
                  Finding truck routes and checking the weather at each checkpoint…
                </p>
              )}
              {state.status === 'error' && <ErrorBanner error={state.error} />}
              {plan && (
                <>
                  <Notices notices={plan.notices} />
                  <RecommendationPanel plan={plan} />
                </>
              )}
            </div>
          </aside>

          <section
            ref={mapSectionRef}
            aria-label="Map of routes, risk-coded checkpoints and the weather heatmap"
            className="min-w-0 scroll-mt-4 overflow-hidden rounded-lg bg-white shadow-sm"
          >
            {plan && <HeatmapControls heatmap={plan.heatmap} settings={heatmap} onChange={setHeatmap} />}
            <div className="relative h-[55vh] min-h-80 bg-slate-200 lg:h-[64vh]">
              <MapView
                plan={plan}
                selectedRoute={selectedRoute}
                heatmap={heatmap}
                onSelectRoute={selectRoute}
                focus={checkpoint?.fromTable ? checkpoint : null}
                onSelectCheckpoint={(picked) => plan && setCheckpoint({ ...picked, plan, fromTable: false })}
              />
              {loading && (
                <div
                  aria-hidden
                  className="absolute inset-0 z-10 flex items-center justify-center bg-white/50 backdrop-blur-[1px]"
                >
                  <span className="flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-slate-700 shadow">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Planning routes…
                  </span>
                </div>
              )}
            </div>
            <div className="border-t border-slate-200 px-3 py-2">
              <MapLegend
                routes={(plan?.routes ?? []).map((route, index) => ({
                  name: route.name,
                  color: ROUTE_COLORS[index] ?? '#2563eb',
                }))}
              />
            </div>
          </section>
        </div>

        {plan && selectedRoute ? (
          <>
            <section aria-labelledby="routes-heading" className="space-y-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 id="routes-heading" className="text-base font-semibold">
                  Route options
                </h2>
                <p className="text-xs text-slate-500">
                  Ranked by Severe miles, then High miles, average risk and travel time. Select a route to
                  highlight it on the map.
                </p>
              </div>
              <RouteCards plan={plan} selectedId={selectedId} onSelect={selectRoute} />
              <p className="text-xs text-slate-500">
                Load rules use the cargo weight ({formatPounds(plan.input.payload_weight_lb)}). Routing
                assumes a gross vehicle weight of {formatPounds(plan.assumptions.gross_vehicle_weight_lb)}{' '}
                (cargo plus an assumed {formatPounds(plan.assumptions.tare_weight_lb)} tractor and trailer).
              </p>
            </section>
            <CheckpointTable
              key={selectedRoute.id}
              route={selectedRoute}
              selectedSeq={checkpoint?.routeId === selectedRoute.id ? checkpoint.seq : null}
              onSelect={showCheckpoint}
            />
          </>
        ) : (
          !loading && <GettingStarted />
        )}
      </div>
    </div>
  )
}

const STEPS = [
  ['Plan a trip', 'Enter origin, destination, departure time and cargo weight.'],
  ['Compare routes', 'Up to three truck routes, ranked by Severe and High risk miles along the way.'],
  ['Inspect the weather', 'Check each checkpoint at its arrival time and scrub the 48-hour heatmap.'],
] as const

function GettingStarted() {
  return (
    <section aria-label="How it works" className="rounded-lg bg-white p-4 shadow-sm">
      <ol className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {STEPS.map(([title, text], index) => (
          <li key={title} className="flex gap-3">
            <span
              aria-hidden
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-800 text-sm font-semibold text-white"
            >
              {index + 1}
            </span>
            <div>
              <p className="text-sm font-semibold">{title}</p>
              <p className="text-xs text-slate-600">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
