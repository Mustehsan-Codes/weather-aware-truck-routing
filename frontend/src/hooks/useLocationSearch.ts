import { useEffect, useState } from 'react'

import type { ApiClient } from '../services/apiClient'
import type { Place } from '../types/api'

export const SEARCH_DEBOUNCE_MS = 350
export const MIN_QUERY_LENGTH = 3

export interface LocationSearchState {
  results: Place[]
  loading: boolean
  error: string | null
}

interface Answer {
  query: string
  results: Place[]
  error: string | null
}

const IDLE: LocationSearchState = { results: [], loading: false, error: null }

/**
 * Debounced place search. Each answer is stored with the query it belongs to,
 * and stale requests are aborted, so results always match the latest text.
 */
export function useLocationSearch(client: ApiClient, query: string, enabled: boolean): LocationSearchState {
  const [answer, setAnswer] = useState<Answer>({ query: '', results: [], error: null })
  const trimmed = query.trim()
  const active = enabled && trimmed.length >= MIN_QUERY_LENGTH

  useEffect(() => {
    if (!active) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      client
        .searchPlaces(trimmed, controller.signal)
        .then((results) => setAnswer({ query: trimmed, results, error: null }))
        .catch(() => {
          if (!controller.signal.aborted) {
            setAnswer({ query: trimmed, results: [], error: 'Place search is unavailable right now.' })
          }
        })
    }, SEARCH_DEBOUNCE_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [client, trimmed, active])

  if (!active) return IDLE
  if (answer.query !== trimmed) return { results: answer.results, loading: true, error: null }
  return { results: answer.results, loading: false, error: answer.error }
}
