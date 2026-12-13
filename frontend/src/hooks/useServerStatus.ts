import { useCallback, useEffect, useSyncExternalStore } from 'react'

import type { Readiness, ServerState } from '../services/readiness'

/** Starts the readiness check on mount and follows its state. */
export function useServerStatus(readiness: Readiness): { state: ServerState; retry: () => void } {
  const state = useSyncExternalStore(readiness.subscribe, readiness.getState)
  const retry = useCallback(() => {
    readiness.waitUntilReady().catch(() => undefined)
  }, [readiness])

  useEffect(() => {
    retry()
  }, [retry])

  return { state, retry }
}
