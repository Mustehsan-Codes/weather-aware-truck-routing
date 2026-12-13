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
    <div className="space-y-1.5 border-b border-slate-200 bg-white px-3 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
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
        <div className="flex min-w-56 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={() => onChange({ ...settings, playing: !settings.playing, visible: true })}
            aria-label={settings.playing ? 'Pause forecast animation' : 'Play forecast animation'}
            className="shrink-0 rounded-full bg-navy-800 p-1.5 text-white hover:bg-navy-700"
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
        <p className="min-w-52 font-semibold text-slate-800 tabular-nums" aria-live="polite">
          {label}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
        <div className="w-52" aria-hidden>
          <div
            className="h-1.5 rounded"
            style={{
              background:
                'linear-gradient(to right, rgba(21,128,61,0.35), rgba(202,138,4,0.7) 30%, rgba(234,88,12,0.8) 55%, rgba(220,38,38,0.85) 80%, rgba(127,29,29,0.95))',
            }}
          />
          <div className="mt-0.5 flex justify-between text-[10px]">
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
        <p className="min-w-0 flex-1">
          {unavailable > 0
            ? `${unavailable} of ${heatmap.points.length} points unavailable for this hour (not drawn).`
            : `${heatmap.points.length} forecast points along the corridor.`}{' '}
          The ringed marker shows where the selected route expects the truck at this hour.
        </p>
        <p className="text-slate-500">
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
    </div>
  )
}
