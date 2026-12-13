import { AlertTriangle, CheckCircle2, CircleAlert, Info, Loader2, RefreshCw } from 'lucide-react'

import type { ApiError } from '../services/apiClient'
import { describeError } from '../utils/errors'
import type { ServerState } from '../services/readiness'

export function ServerStatusChip({ state, onRetry }: { state: ServerState; onRetry: () => void }) {
  const base = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium'
  switch (state) {
    case 'ready':
      return (
        <span className={`${base} bg-emerald-500/15 text-emerald-100`}>
          <CheckCircle2 aria-hidden className="h-3.5 w-3.5" /> Server ready
        </span>
      )
    case 'checking':
      return (
        <output className={`${base} bg-white/10 text-slate-200`}>
          <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> Connecting…
        </output>
      )
    case 'starting':
      return (
        <output className={`${base} bg-amber-400/20 text-amber-100`}>
          <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" /> Starting server (free tier, about 1
          minute)…
        </output>
      )
    case 'unavailable':
      return (
        <button
          type="button"
          onClick={onRetry}
          className={`${base} bg-red-500/20 text-red-100 hover:bg-red-500/30`}
        >
          <RefreshCw aria-hidden className="h-3.5 w-3.5" /> Server unavailable, retry
        </button>
      )
    default: {
      const exhaustive: never = state
      return exhaustive
    }
  }
}

export function ErrorBanner({ error }: { error: ApiError }) {
  const { title, message } = describeError(error)
  return (
    <div
      role="alert"
      className="flex gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900"
    >
      <CircleAlert aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">{title}</p>
        <p>{message}</p>
      </div>
    </div>
  )
}

export function Notices({ notices }: { notices: { code: string; message: string }[] }) {
  if (notices.length === 0) return null
  return (
    <ul className="space-y-2">
      {notices.map((notice) => {
        const warning = notice.code === 'weather_unavailable'
        const Icon = warning ? AlertTriangle : Info
        return (
          <li
            key={notice.code}
            className={`flex gap-2 rounded-md border p-2.5 text-xs ${
              warning
                ? 'border-amber-300 bg-amber-50 text-amber-950'
                : 'border-sky-200 bg-sky-50 text-sky-950'
            }`}
          >
            <Icon aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{notice.message}</span>
          </li>
        )
      })}
    </ul>
  )
}
