import type { z } from 'zod'

import {
  apiErrorSchema,
  geocodeResponseSchema,
  healthSchema,
  tripPlanSchema,
  type Place,
  type PlanTripRequest,
  type TripPlan,
} from '../types/api'
import { createReadiness, type Readiness, type ReadinessOptions } from './readiness'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  readonly details: unknown
  readonly retryAfterSeconds: number | null

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    retryAfterSeconds?: number | null,
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.retryAfterSeconds = retryAfterSeconds ?? null
  }
}

// Planning waits on the routing rate limit (up to ~20 s) plus several routing
// and weather calls, so it gets a generous ceiling.
const PLAN_TIMEOUT_MS = 90_000
const SEARCH_TIMEOUT_MS = 10_000

export interface ApiClientOptions {
  baseUrl: string
  fetchImpl?: typeof fetch
  readiness?: Readiness
  readinessOptions?: Omit<ReadinessOptions, 'check'>
}

function isJson(response: Response) {
  return (response.headers.get('content-type') ?? '').includes('application/json')
}

function retryAfter(response: Response): number | null {
  const value = Number(response.headers.get('retry-after'))
  return Number.isFinite(value) && value > 0 ? value : null
}

export function createApiClient({
  baseUrl,
  fetchImpl = fetch.bind(globalThis),
  readiness,
  readinessOptions,
}: ApiClientOptions) {
  const url = (path: string) => `${baseUrl}${path}`

  async function checkHealth(signal: AbortSignal): Promise<boolean> {
    const response = await fetchImpl(url('/api/health/'), { headers: { Accept: 'application/json' }, signal })
    if (!response.ok || !isJson(response)) return false
    return healthSchema.safeParse(await response.json()).success
  }

  const serverReadiness = readiness ?? createReadiness({ ...readinessOptions, check: checkHealth })

  async function request<S extends z.ZodType>(
    path: string,
    schema: S,
    init: RequestInit,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<z.infer<S>> {
    const timeout = AbortSignal.timeout(timeoutMs)
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout
    let response: Response
    try {
      response = await fetchImpl(url(path), {
        ...init,
        headers: { Accept: 'application/json', ...init.headers },
        signal: combined,
      })
    } catch (error) {
      if (signal?.aborted) throw error
      if (timeout.aborted) {
        throw new ApiError(0, 'client_timeout', 'The server took too long to respond. Please try again.')
      }
      throw new ApiError(
        0,
        'network_error',
        'Could not reach the server. Check your connection and try again.',
      )
    }

    const body: unknown = isJson(response) ? await response.json() : null
    if (!response.ok) {
      const parsed = apiErrorSchema.safeParse(body)
      if (parsed.success) {
        const { code, message, details } = parsed.data.error
        throw new ApiError(response.status, code, message, details, retryAfter(response))
      }
      throw new ApiError(
        response.status,
        'http_error',
        `The server returned an unexpected error (${response.status}).`,
      )
    }
    const parsed = schema.safeParse(body)
    if (!parsed.success) {
      console.error('Unexpected response shape', parsed.error.issues)
      throw new ApiError(
        response.status,
        'invalid_response',
        'The server sent a response this app cannot read.',
      )
    }
    return parsed.data
  }

  return {
    readiness: serverReadiness,

    async planTrip(body: PlanTripRequest, signal?: AbortSignal): Promise<TripPlan> {
      await serverReadiness.waitUntilReady()
      return request(
        '/api/trips/plan/',
        tripPlanSchema,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
        PLAN_TIMEOUT_MS,
        signal,
      )
    },

    async searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
      await serverReadiness.waitUntilReady()
      const params = new URLSearchParams({ q: query })
      const data = await request(
        `/api/geocode/?${params}`,
        geocodeResponseSchema,
        {},
        SEARCH_TIMEOUT_MS,
        signal,
      )
      return data.results
    },
  }
}

export type ApiClient = ReturnType<typeof createApiClient>
