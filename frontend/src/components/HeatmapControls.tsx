import { Pause, Play } from 'lucide-react'
import { useEffect, useId } from 'react'

import type { Heatmap, HeatmapVariable } from '../types/api'
import { forecastLabel } from '../utils/format'
import { unavailablePointCount } from '../utils/geojson'
import { HEATMAP_VARIABLES } from '../utils/heatmapStyle'

export interface HeatmapSettings {
  visible: boolean
  variable: HeatmapVariable
  hourIndex: number
  playing: boolean
}

interface HeatmapControlsProps {
  heatmap: Heatmap
  settings: HeatmapSettings
  onChange: (settings: HeatmapSettings) => void
}

const PLAY_STEP_MS = 700

export function HeatmapControls({ heatmap, settings, onChange }: HeatmapControlsProps) {
  const id = useId()
  const lastIndex = heatmap.hours.length - 1
  const meta = HEATMAP_VARIABLES[settings.variable]
  const unavailable = unavailablePointCount(heatmap, settings.variable, settings.hourIndex)
  const label = forecastLabel(heatmap, settings.hourIndex)
  const [moderate, high, severe, noTravel] = meta.thresholds

  useEffect(() => {
    if (!settings.playing) return
    const timer = setTimeout(() => {
      const next = settings.hourIndex >= lastIndex ? 0 : settings.hourIndex + 1
      onChange({ ...settings, hourIndex: next })
    }, PLAY_STEP_MS)
    return () => clearTimeout(timer)
  }, [settings, lastIndex, onChange])

  return (
    <div className="w-full rounded-lg bg-white/95 p-3 text-xs shadow-md backdrop-blur sm:w-80">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 font-semibold text-slate-800">
          <input
            type="checkbox"
            checked={settings.visible}
            onChange={(event) => onChange({ ...settings, visible: event.target.checked, playing: false })}
          />
          Weather heatmap
        </label>
        <select
          aria-label="Heatmap variable"
          value={settings.variable}
          onChange={(event) => onChange({ ...settings, variable: event.target.value as HeatmapVariable })}
          className="rounded border border-slate-300 bg-white px-1.5 py-1"
        >
          {(Object.keys(HEATMAP_VARIABLES) as HeatmapVariable[]).map((variable) => (
            <option key={variable} value={variable}>
              {HEATMAP_VARIABLES[variable].label}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChange({ ...settings, playing: !settings.playing, visible: true })}
          aria-label={settings.playing ? 'Pause forecast animation' : 'Play forecast animation'}
          className="rounded-full bg-navy-800 p-1.5 text-white hover:bg-navy-700"
        >
          {settings.playing ? (
            <Pause aria-hidden className="h-3.5 w-3.5" />
          ) : (
            <Play aria-hidden className="h-3.5 w-3.5" />
          )}
        </button>
        <label htmlFor={`${id}-hour`} className="sr-only">
          Forecast hour
        </label>
        <input
          id={`${id}-hour`}
          type="range"
          min={0}
          max={lastIndex}
          step={1}
          value={settings.hourIndex}
          aria-valuetext={label}
          onChange={(event) =>
            onChange({ ...settings, hourIndex: Number(event.target.value), playing: false })
          }
          className="w-full accent-navy-800"
        />
      </div>
      <p className="mt-1 font-medium text-slate-800" aria-live="polite">
        {label}
      </p>

      <div className="mt-2" aria-hidden>
        <div
          className="h-2 rounded"
          style={{
            background:
              'linear-gradient(to right, rgba(21,128,61,0.35), rgba(202,138,4,0.7) 30%, rgba(234,88,12,0.8) 55%, rgba(220,38,38,0.85) 80%, rgba(127,29,29,0.95))',
          }}
        />
        <div className="mt-0.5 flex justify-between text-[10px] text-slate-600">
          <span>Low</span>
          <span>{moderate}</span>
          <span>{high}</span>
          <span>{severe}</span>
          <span>
            {noTravel} {meta.unit}
          </span>
        </div>
      </div>
      <p className="sr-only">
        Colour bands start at {moderate} (moderate), {high} (high), {severe} (severe) and {noTravel}{' '}
        {meta.unit} (no travel).
      </p>
      <p className="mt-1 text-slate-600">
        {unavailable > 0
          ? `${unavailable} of ${heatmap.points.length} points unavailable for this hour (not drawn).`
          : `${heatmap.points.length} forecast points along the corridor.`}{' '}
        Truck marker shows the selected route’s estimated position at this hour.
      </p>
      <p className="mt-1 text-slate-500">
        Weather data by{' '}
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
        )
      </p>
    </div>
  )
}
