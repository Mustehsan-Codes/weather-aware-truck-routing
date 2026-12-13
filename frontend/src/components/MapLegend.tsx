import { RISK_META, RISK_ORDER } from '../utils/risk'

/** Compact one-line legend for checkpoint risk and route colours. */
export function MapLegend({ routes }: { routes: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-white/95 px-2.5 py-1.5 text-[11px] shadow-md backdrop-blur">
      <span className="font-semibold text-slate-800">Risk</span>
      {RISK_ORDER.map((risk) => {
        const meta = RISK_META[risk]
        const unknown = risk === 'unknown'
        return (
          <span key={risk} className="inline-flex items-center gap-1">
            <span
              aria-hidden
              className="inline-flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-bold"
              style={
                unknown
                  ? { border: `2px dashed ${meta.color}`, color: meta.color, background: '#fff' }
                  : { background: meta.color, color: meta.onColor }
              }
            >
              {meta.letter}
            </span>
            {meta.label}
          </span>
        )
      })}
      {routes.map((route) => (
        <span key={route.name} className="inline-flex items-center gap-1">
          <span aria-hidden className="h-1.5 w-5 rounded-full" style={{ background: route.color }} />
          {route.name}
        </span>
      ))}
    </div>
  )
}
