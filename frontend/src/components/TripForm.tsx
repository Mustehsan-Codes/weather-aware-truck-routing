import { Loader2, Route as RouteIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import type { Place, PlanTripRequest } from '../types/api'
import { defaultDeparture, toDateTimeLocalValue } from '../utils/format'
import { MAX_PAYLOAD_LB, validateTrip, type TripErrors } from '../utils/validation'
import { LocationField } from './LocationField'

const INTERVALS = [10, 25, 50] as const
type Interval = (typeof INTERVALS)[number]

interface TripFormProps {
  onSubmit: (request: PlanTripRequest) => void
  busy: boolean
  now?: () => Date
}

export function TripForm({ onSubmit, busy, now = () => new Date() }: TripFormProps) {
  const [origin, setOrigin] = useState<Place | null>(null)
  const [destination, setDestination] = useState<Place | null>(null)
  const [departure, setDeparture] = useState(() => toDateTimeLocalValue(defaultDeparture(now())))
  const [payload, setPayload] = useState('38000')
  const [interval, setCheckpointInterval] = useState<Interval>(25)
  const [errors, setErrors] = useState<TripErrors>({})

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    const found = validateTrip({ origin, destination, departure, payload }, now())
    setErrors(found)
    if (Object.keys(found).length > 0 || !origin || !destination) return
    onSubmit({
      origin,
      destination,
      departure_time: new Date(departure).toISOString(),
      payload_weight_lb: Number(payload),
      checkpoint_interval_miles: interval,
    })
  }

  return (
    <form onSubmit={handleSubmit} noValidate aria-label="Plan a trip" className="space-y-3">
      <LocationField
        label="Origin"
        placeholder="e.g. Dallas, TX"
        value={origin}
        onChange={setOrigin}
        error={errors.origin}
      />
      <LocationField
        label="Destination"
        placeholder="e.g. Houston, TX"
        value={destination}
        onChange={setDestination}
        error={errors.destination}
      />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="departure" className="mb-1 block text-sm font-medium text-slate-700">
            Departure (your local time)
          </label>
          <input
            id="departure"
            type="datetime-local"
            value={departure}
            onChange={(event) => setDeparture(event.target.value)}
            aria-invalid={Boolean(errors.departure)}
            aria-describedby={errors.departure ? 'departure-error' : undefined}
            className={`w-full rounded-md border bg-white px-2 py-2 text-sm shadow-sm ${
              errors.departure ? 'border-red-500' : 'border-slate-300'
            }`}
          />
          {errors.departure && (
            <p id="departure-error" className="mt-1 text-xs text-red-700">
              {errors.departure}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="interval" className="mb-1 block text-sm font-medium text-slate-700">
            Weather checkpoint every
          </label>
          <select
            id="interval"
            value={interval}
            onChange={(event) => setCheckpointInterval(Number(event.target.value) as Interval)}
            className="w-full rounded-md border border-slate-300 bg-white px-2 py-2 text-sm shadow-sm"
          >
            {INTERVALS.map((miles) => (
              <option key={miles} value={miles}>
                {miles} miles
              </option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label htmlFor="payload" className="mb-1 block text-sm font-medium text-slate-700">
          Cargo weight (lb)
        </label>
        <input
          id="payload"
          type="number"
          inputMode="numeric"
          min={1}
          max={MAX_PAYLOAD_LB}
          step={500}
          value={payload}
          onChange={(event) => setPayload(event.target.value)}
          aria-invalid={Boolean(errors.payload)}
          aria-describedby={`payload-hint${errors.payload ? ' payload-error' : ''}`}
          className={`w-full rounded-md border bg-white px-2 py-2 text-sm shadow-sm ${
            errors.payload ? 'border-red-500' : 'border-slate-300'
          }`}
        />
        <p id="payload-hint" className="mt-1 text-xs text-slate-500">
          Load only, excluding tractor and trailer. Used for the wind load rules.
        </p>
        {errors.payload && (
          <p id="payload-error" className="mt-1 text-xs text-red-700">
            {errors.payload}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={busy}
        className="flex w-full items-center justify-center gap-2 rounded-md bg-navy-800 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-navy-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? (
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
        ) : (
          <RouteIcon aria-hidden className="h-4 w-4" />
        )}
        {busy ? 'Planning routes…' : 'Plan routes'}
      </button>
    </form>
  )
}
