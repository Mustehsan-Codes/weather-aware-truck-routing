import type { AnalysisStatus, AssessedRisk } from '../types/api'
import { RISK_META, STATUS_META } from '../utils/risk'

/** Risk shown as colour, letter and text, so it never relies on colour alone. */
export function RiskBadge({ risk, compact = false }: { risk: AssessedRisk; compact?: boolean }) {
  const meta = RISK_META[risk]
  const unknown = risk === 'unknown'
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
      <span
        aria-hidden
        className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
          unknown ? 'border-2 border-dashed' : ''
        }`}
        style={
          unknown
            ? { borderColor: meta.color, color: meta.color, background: '#fff' }
            : { background: meta.color, color: meta.onColor }
        }
      >
        {meta.letter}
      </span>
      {compact ? <span className="sr-only">{meta.label}</span> : meta.label}
    </span>
  )
}

const TONE_CLASSES = {
  ok: 'bg-emerald-50 text-emerald-800 ring-emerald-600/30',
  warn: 'bg-amber-50 text-amber-900 ring-amber-600/30',
  danger: 'bg-red-50 text-red-800 ring-red-600/30',
  muted: 'bg-slate-100 text-slate-700 ring-slate-500/30',
} as const

export function StatusBadge({ status }: { status: AnalysisStatus }) {
  const meta = STATUS_META[status]
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${TONE_CLASSES[meta.tone]}`}
    >
      {meta.label}
    </span>
  )
}
