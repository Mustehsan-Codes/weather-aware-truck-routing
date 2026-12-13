import { useApiClient } from './hooks/apiClientContext'
import { useServerStatus } from './hooks/useServerStatus'
import { useTripPlan } from './hooks/useTripPlan'
import { ErrorBanner, Notices, ServerStatusChip } from './components/StatusMessages'
import { TripForm } from './components/TripForm'

export default function App() {
  const client = useApiClient()
  const server = useServerStatus(client.readiness)
  const { state, submit } = useTripPlan(client)
  const plan = state.status === 'success' ? state.plan : null

  return (
    <div className="flex min-h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-navy-900 px-4 py-3 text-white">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">RouteWise Weather</h1>
          <p className="text-xs text-slate-300">Weather-aware truck route planning</p>
        </div>
        <ServerStatusChip state={server.state} onRetry={server.retry} />
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 space-y-4 p-4">
        <section aria-labelledby="trip-heading" className="rounded-lg bg-white p-4 shadow-sm lg:max-w-md">
          <h2 id="trip-heading" className="mb-3 text-base font-semibold">
            Trip details
          </h2>
          <TripForm onSubmit={submit} busy={state.status === 'loading'} />
        </section>
        <div aria-live="polite" className="space-y-3 lg:max-w-md">
          {state.status === 'loading' && (
            <p className="text-sm text-slate-600">Finding routes and checking weather…</p>
          )}
          {state.status === 'error' && <ErrorBanner error={state.error} />}
          {plan && (
            <>
              <Notices notices={plan.notices} />
              <p className="text-sm">
                {plan.routes.length} route{plan.routes.length === 1 ? '' : 's'} planned.
              </p>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
