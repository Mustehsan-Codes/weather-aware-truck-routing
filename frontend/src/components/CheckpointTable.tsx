import { ArrowDown, ArrowUp, ArrowUpDown, MapPin } from 'lucide-react'
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'

import type { AssessedRisk, Checkpoint, Route } from '../types/api'
import { formatDateTime, formatMiles } from '../utils/format'
import { RISK_META, RISK_ORDER, riskFactors } from '../utils/risk'
import { RiskBadge } from './RiskBadge'

type SortKey = 'seq' | 'risk' | 'wind'
type SortDirection = 'ascending' | 'descending'

const SORTERS: Record<SortKey, (a: Checkpoint, b: Checkpoint) => number> = {
  seq: (a, b) => a.seq - b.seq,
  risk: (a, b) => RISK_META[a.final_risk].rank - RISK_META[b.final_risk].rank || a.seq - b.seq,
  wind: (a, b) => (a.weather?.wind_mph ?? -1) - (b.weather?.wind_mph ?? -1) || a.seq - b.seq,
}

interface CheckpointTableProps {
  route: Route
  selectedSeq?: number | null
  onSelect?: (seq: number) => void
}

export function CheckpointTable({ route, selectedSeq = null, onSelect }: CheckpointTableProps) {
  const [sort, setSort] = useState<{ key: SortKey; direction: SortDirection }>({
    key: 'seq',
    direction: 'ascending',
  })
  const [filter, setFilter] = useState<AssessedRisk | 'all'>('all')
  const scrollRef = useRef<HTMLDivElement>(null)

  // Keep the row picked on the map visible inside the scroll area (not the page).
  useEffect(() => {
    const container = scrollRef.current
    const row = container?.querySelector<HTMLElement>(`[data-seq="${selectedSeq}"]`)
    if (!container || !row) return
    const top = row.getBoundingClientRect().top - container.getBoundingClientRect().top
    if (top < 40 || top > container.clientHeight - row.offsetHeight) {
      container.scrollTop += top - container.clientHeight / 2
    }
  }, [selectedSeq])

  const rows = useMemo(() => {
    const filtered = route.checkpoints.filter((c) => filter === 'all' || c.final_risk === filter)
    const sorted = [...filtered].sort(SORTERS[sort.key])
    return sort.direction === 'ascending' ? sorted : sorted.reverse()
  }, [route.checkpoints, filter, sort])

  const toggleSort = (key: SortKey) =>
    setSort((current) =>
      current.key === key
        ? { key, direction: current.direction === 'ascending' ? 'descending' : 'ascending' }
        : { key, direction: key === 'seq' ? 'ascending' : 'descending' },
    )

  const header = (key: SortKey, label: string) => {
    const active = sort.key === key
    const Icon = !active ? ArrowUpDown : sort.direction === 'ascending' ? ArrowUp : ArrowDown
    return (
      <th
        scope="col"
        aria-sort={active ? sort.direction : 'none'}
        className="px-2 py-2 text-left font-medium"
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          className="inline-flex items-center gap-1 hover:text-sky-700"
        >
          {label}
          <Icon aria-hidden className="h-3.5 w-3.5" />
        </button>
      </th>
    )
  }

  return (
    <section aria-labelledby="checkpoints-heading" className="rounded-lg bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-3 py-2">
        <h2 id="checkpoints-heading" className="text-base font-semibold">
          Checkpoints · {route.name}
        </h2>
        <label className="flex items-center gap-2 text-xs text-slate-600">
          Show
          <select
            value={filter}
            onChange={(event) => setFilter(event.target.value as AssessedRisk | 'all')}
            className="rounded border border-slate-300 bg-white px-1.5 py-1 text-xs"
          >
            <option value="all">All risk levels ({route.checkpoints.length})</option>
            {RISK_ORDER.map((risk) => {
              const count = route.checkpoints.filter((c) => c.final_risk === risk).length
              return (
                <option key={risk} value={risk} disabled={count === 0}>
                  {RISK_META[risk].label} ({count})
                </option>
              )
            })}
          </select>
        </label>
      </div>
      <p className="px-3 pt-2 text-xs text-slate-500">
        Weather at each checkpoint’s estimated arrival time (model estimate: no rest breaks or traffic). Times
        in your time zone.{onSelect && ' Select a row to show it on the map.'} Weather data by{' '}
        <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="underline">
          Open-Meteo.com
        </a>{' '}
        (
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          CC BY 4.0
        </a>
        ).
      </p>
      <div ref={scrollRef} className="mt-2 max-h-[28rem] overflow-auto">
        <table className="w-full text-xs">
          <caption className="sr-only">Checkpoints for {route.name}</caption>
          <thead className="sticky top-0 bg-slate-50 text-slate-600">
            <tr>
              {header('seq', 'Mile')}
              <th scope="col" className="px-2 py-2 text-left font-medium">
                ETA
              </th>
              {header('wind', 'Wind (mph)')}
              <th scope="col" className="px-2 py-2 text-left font-medium">
                Rain (in/hr)
              </th>
              <th scope="col" className="px-2 py-2 text-left font-medium">
                Snow (in/hr)
              </th>
              {header('risk', 'Risk')}
              <th scope="col" className="px-2 py-2 text-left font-medium">
                Why
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((checkpoint) => (
              <tr
                key={checkpoint.seq}
                data-seq={checkpoint.seq}
                onClick={onSelect ? () => onSelect(checkpoint.seq) : undefined}
                className={`border-t border-slate-100 ${onSelect ? 'cursor-pointer hover:bg-sky-50' : ''} ${
                  checkpoint.seq === selectedSeq ? 'bg-sky-100' : ''
                }`}
              >
                <td className="px-2 py-1.5 whitespace-nowrap tabular-nums">
                  {onSelect ? (
                    // The row handles the click; the button gives keyboard users the same action.
                    <button
                      type="button"
                      aria-label={`Show mile ${Math.round(checkpoint.distance_miles)} on the map`}
                      className="inline-flex items-center gap-1 rounded hover:text-sky-700 focus-visible:outline-2 focus-visible:outline-sky-600"
                    >
                      <MapPin aria-hidden className="h-3.5 w-3.5 text-slate-400" />
                      {formatMiles(checkpoint.distance_miles)}
                    </button>
                  ) : (
                    formatMiles(checkpoint.distance_miles)
                  )}
                </td>
                <td className="px-2 py-1.5 whitespace-nowrap">{formatDateTime(checkpoint.eta)}</td>
                {checkpoint.weather ? (
                  <>
                    <td className="px-2 py-1.5 tabular-nums">{checkpoint.weather.wind_mph.toFixed(1)}</td>
                    <td className="px-2 py-1.5 tabular-nums">{checkpoint.weather.rain_in_hr.toFixed(2)}</td>
                    <td className="px-2 py-1.5 tabular-nums">{checkpoint.weather.snow_in_hr.toFixed(2)}</td>
                  </>
                ) : (
                  <td colSpan={3} className="px-2 py-1.5 text-slate-500 italic">
                    Weather unavailable
                  </td>
                )}
                <td className="px-2 py-1.5">
                  <RiskBadge risk={checkpoint.final_risk} />
                </td>
                <td className="px-2 py-1.5 text-slate-600">
                  {riskFactors(checkpoint).map((reason, index) => (
                    <Fragment key={reason}>
                      {index > 0 && ' · '}
                      <span
                        className={
                          reason === checkpoint.load_rule_applied ? 'font-semibold text-red-800' : undefined
                        }
                      >
                        {reason}
                      </span>
                    </Fragment>
                  ))}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-4 text-center text-slate-500">
                  No checkpoints at this risk level.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
