import { RISK_META, RISK_ORDER } from '../utils/risk'

/** One-line legend for checkpoint risk, route colours and the truck marker. */
export function MapLegend({ routes }: { routes: { name: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-700">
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
      {routes.length > 0 && (
        <span className="inline-flex items-center gap-1">
          <span aria-hidden className="h-3.5 w-3.5 rounded-full border-[3px] border-yellow-400 bg-navy-900" />
          Truck at forecast hour
        </span>
      )}
    </div>
  )
}
