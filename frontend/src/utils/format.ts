import type { Heatmap } from '../types/api'

const timeZoneName = (date: Date, timeZone?: string) =>
  new Intl.DateTimeFormat('en-US', { timeZoneName: 'short', timeZone })
    .formatToParts(date)
    .find((part) => part.type === 'timeZoneName')?.value ?? ''

/** "Mon 14:30 CST": local time in the viewer's zone, always labelled. */
export function formatDateTime(iso: string, timeZone?: string): string {
  const date = new Date(iso)
  const text = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date)
  return `${text} ${timeZoneName(date, timeZone)}`.trim()
}

export function formatFullDateTime(iso: string, timeZone?: string): string {
  const date = new Date(iso)
  const text = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(date)
  return `${text} ${timeZoneName(date, timeZone)}`.trim()
}

export function formatDuration(minutes: number): string {
  const rounded = Math.round(minutes)
  const hours = Math.floor(rounded / 60)
  const mins = rounded % 60
  if (hours === 0) return `${mins} min`
  return mins === 0 ? `${hours} h` : `${hours} h ${mins} min`
}

export function formatMiles(miles: number): string {
  return `${miles.toLocaleString('en-US', { maximumFractionDigits: miles < 10 ? 1 : 0 })} mi`
}

export function formatPounds(pounds: number): string {
  return `${Math.round(pounds).toLocaleString('en-US')} lb`
}

/** Value for an <input type="datetime-local"> in the viewer's zone. */
export function toDateTimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Next full hour plus one, a sensible default departure. */
export function defaultDeparture(now = new Date()): Date {
  const date = new Date(now)
  date.setMinutes(0, 0, 0)
  date.setHours(date.getHours() + 2)
  return date
}

/** "Forecast +12 h · Tue 02:00 CST" for the heatmap slider. */
export function forecastLabel(heatmap: Heatmap, hourIndex: number): string {
  const hour = heatmap.hours[hourIndex]
  return hour ? `Forecast +${hourIndex} h · ${formatDateTime(hour)}` : ''
}
