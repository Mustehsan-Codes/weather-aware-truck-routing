import type { Place } from '../types/api'

export const MAX_PAYLOAD_LB = 80_000
const MAX_DAYS_AHEAD = 7

export type TripErrors = Partial<Record<'origin' | 'destination' | 'departure' | 'payload', string>>

/** Client-side checks give quick feedback; the server re-validates everything. */
export function validateTrip(
  values: { origin: Place | null; destination: Place | null; departure: string; payload: string },
  now: Date,
): TripErrors {
  const errors: TripErrors = {}
  if (!values.origin) errors.origin = 'Choose a starting place from the suggestions.'
  if (!values.destination) errors.destination = 'Choose a destination from the suggestions.'
  if (
    values.origin &&
    values.destination &&
    values.origin.lat === values.destination.lat &&
    values.origin.lon === values.destination.lon
  ) {
    errors.destination = 'Destination must be different from the origin.'
  }
  const departure = new Date(values.departure)
  if (!values.departure || Number.isNaN(departure.getTime())) {
    errors.departure = 'Enter a departure date and time.'
  } else if (departure.getTime() < now.getTime() - 60 * 60 * 1000) {
    errors.departure = 'Departure can’t be more than 1 hour in the past.'
  } else if (departure.getTime() > now.getTime() + MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000) {
    errors.departure = 'Departure must be within the next 7 days (forecast range).'
  }
  const payload = Number(values.payload)
  if (!values.payload.trim() || !Number.isFinite(payload) || payload <= 0) {
    errors.payload = 'Enter the cargo weight in pounds.'
  } else if (payload > MAX_PAYLOAD_LB) {
    errors.payload = `Cargo weight can be at most ${MAX_PAYLOAD_LB.toLocaleString('en-US')} lb.`
  }
  return errors
}
