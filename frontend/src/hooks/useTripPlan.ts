import { useCallback, useEffect, useRef, useState } from 'react'

import { ApiError, type ApiClient } from '../services/apiClient'
import { ServerUnavailableError } from '../services/readiness'
import type { PlanTripRequest, TripPlan } from '../types/api'

export type TripPlanState =
  | { status: 'idle' }
  | { status: 'loading'; previous: TripPlan | null }
  | { status: 'success'; plan: TripPlan }
  | { status: 'error'; error: ApiError; previous: TripPlan | null }

function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error
  if (error instanceof ServerUnavailableError) {
    return new ApiError(
      0,
      'server_unavailable',
      'The server is still not responding. Please try again in a minute.',
    )
  }
  return new ApiError(0, 'unknown_error', 'Something went wrong. Please try again.')
}

/**
 * One trip request at a time: a new submit aborts the previous one, and a
 * response that arrives after a newer request started is ignored.
 */
export function useTripPlan(client: ApiClient) {
  const [state, setState] = useState<TripPlanState>({ status: 'idle' })
  const controllerRef = useRef<AbortController | null>(null)
  const requestIdRef = useRef(0)

  useEffect(() => () => controllerRef.current?.abort(), [])

  const submit = useCallback(
    async (request: PlanTripRequest) => {
      controllerRef.current?.abort()
      const controller = new AbortController()
      controllerRef.current = controller
      const requestId = ++requestIdRef.current
      setState((current) => ({
        status: 'loading',
        previous:
          current.status === 'success' ? current.plan : current.status === 'idle' ? null : current.previous,
      }))
      try {
        const plan = await client.planTrip(request, controller.signal)
        if (requestId === requestIdRef.current) setState({ status: 'success', plan })
      } catch (error) {
        if (controller.signal.aborted || requestId !== requestIdRef.current) return
        setState((current) => ({
          status: 'error',
          error: toApiError(error),
          previous: current.status === 'loading' ? current.previous : null,
        }))
      }
    },
    [client],
  )

  return { state, submit }
}
