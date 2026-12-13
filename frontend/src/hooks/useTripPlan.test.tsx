import { act, renderHook } from '@testing-library/react'

import { ApiError } from '../services/apiClient'
import { makePlan } from '../test/fixtures'
import { fakeClient } from '../test/renderWithClient'
import type { PlanTripRequest, TripPlan } from '../types/api'
import { useTripPlan } from './useTripPlan'

const request = {} as PlanTripRequest

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('useTripPlan', () => {
  it('goes from loading to success', async () => {
    const pending = deferred<TripPlan>()
    const client = fakeClient({ planTrip: () => pending.promise })
    const { result } = renderHook(() => useTripPlan(client))
    act(() => {
      void result.current.submit(request)
    })
    expect(result.current.state.status).toBe('loading')
    await act(async () => pending.resolve(makePlan()))
    expect(result.current.state.status).toBe('success')
  })

  it('ignores a slow earlier response once a newer request has started', async () => {
    const first = deferred<TripPlan>()
    const second = deferred<TripPlan>()
    const signals: AbortSignal[] = []
    const queue = [first, second]
    const client = fakeClient({
      planTrip: (_req, signal) => {
        if (signal) signals.push(signal)
        return (queue.shift() as ReturnType<typeof deferred<TripPlan>>).promise
      },
    })
    const { result } = renderHook(() => useTripPlan(client))
    act(() => {
      void result.current.submit(request)
    })
    act(() => {
      void result.current.submit(request)
    })
    expect(signals[0]?.aborted).toBe(true)
    const newer = makePlan({ generated_at: '2026-12-14T15:00:00.000Z' })
    await act(async () => second.resolve(newer))
    await act(async () => first.resolve(makePlan()))
    expect(result.current.state).toEqual({ status: 'success', plan: newer })
  })

  it('keeps the previous plan visible when a later request fails', async () => {
    const plan = makePlan()
    const responses: Array<() => Promise<TripPlan>> = [
      async () => plan,
      async () => {
        throw new ApiError(503, 'server_busy', 'Busy.')
      },
    ]
    const client = fakeClient({ planTrip: () => (responses.shift() as () => Promise<TripPlan>)() })
    const { result } = renderHook(() => useTripPlan(client))
    await act(async () => result.current.submit(request))
    await act(async () => result.current.submit(request))
    expect(result.current.state).toMatchObject({
      status: 'error',
      previous: plan,
      error: { code: 'server_busy' },
    })
  })
})
