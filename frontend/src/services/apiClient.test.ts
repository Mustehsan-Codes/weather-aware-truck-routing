import { jsonResponse, makePlan } from '../test/fixtures'
import type { PlanTripRequest } from '../types/api'
import { ApiError, createApiClient } from './apiClient'
import { createReadiness } from './readiness'

const BASE = 'https://api.example.com'
const request: PlanTripRequest = {
  origin: { label: 'Dallas', lat: 32.78, lon: -96.8 },
  destination: { label: 'Houston', lat: 29.76, lon: -95.37 },
  departure_time: '2026-12-14T14:00:00.000Z',
  payload_weight_lb: 38_000,
  checkpoint_interval_miles: 25,
}
const ready = () => createReadiness({ check: async () => true })

describe('createApiClient', () => {
  it('posts the trip and returns the validated plan', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(makePlan()))
    const client = createApiClient({ baseUrl: BASE, fetchImpl, readiness: ready() })
    const plan = await client.planTrip(request)
    expect(plan.routes).toHaveLength(2)
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`${BASE}/api/trips/plan/`)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual(request)
  })

  it('turns documented API errors into ApiError with Retry-After', async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: { code: 'server_busy', message: 'Busy.' } }, 503, { 'Retry-After': '7' }),
    )
    const client = createApiClient({ baseUrl: BASE, fetchImpl, readiness: ready() })
    await expect(client.planTrip(request)).rejects.toMatchObject({
      status: 503,
      code: 'server_busy',
      message: 'Busy.',
      retryAfterSeconds: 7,
    })
  })

  it('rejects responses that do not match the schema', async () => {
    const broken = { ...makePlan(), routes: [{ id: 'route-a' }] }
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const client = createApiClient({
      baseUrl: BASE,
      fetchImpl: async () => jsonResponse(broken),
      readiness: ready(),
    })
    await expect(client.planTrip(request)).rejects.toMatchObject({ code: 'invalid_response' })
    spy.mockRestore()
  })

  it('rejects heatmap series that do not line up with points and hours', async () => {
    const plan = makePlan()
    plan.heatmap.series.wind_mph = [[1, 2]]
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const client = createApiClient({
      baseUrl: BASE,
      fetchImpl: async () => jsonResponse(plan),
      readiness: ready(),
    })
    await expect(client.planTrip(request)).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('reports network failures without leaking details', async () => {
    const client = createApiClient({
      baseUrl: BASE,
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch')
      },
      readiness: ready(),
    })
    const error = await client.planTrip(request).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect(error).toMatchObject({ code: 'network_error' })
  })

  it('treats a non-JSON error page as an unexpected error', async () => {
    const fetchImpl = async () => new Response('<html>Bad gateway</html>', { status: 502 })
    const client = createApiClient({ baseUrl: BASE, fetchImpl, readiness: ready() })
    await expect(client.planTrip(request)).rejects.toMatchObject({ code: 'http_error', status: 502 })
  })

  it('waits for the server to be ready before posting the plan', async () => {
    const calls: string[] = []
    let healthAttempts = 0
    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.endsWith('/api/health/')) {
        healthAttempts += 1
        // Render's holding page while the service wakes up, then the real API.
        return healthAttempts < 3
          ? new Response('<html>Service waking up</html>', {
              status: 200,
              headers: { 'Content-Type': 'text/html' },
            })
          : jsonResponse({ status: 'ok', version: '1.0.0', cors_configured: true })
      }
      return jsonResponse(makePlan())
    })
    const client = createApiClient({
      baseUrl: BASE,
      fetchImpl,
      readinessOptions: { sleep: async () => undefined },
    })
    expect(client.readiness.getState()).toBe('checking')
    await client.planTrip(request)
    expect(client.readiness.getState()).toBe('ready')
    expect(calls.filter((url) => url.endsWith('/api/health/'))).toHaveLength(3)
    expect(calls.at(-1)).toBe(`${BASE}/api/trips/plan/`)
  })

  it('passes the query to place search', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      jsonResponse({ results: [{ label: 'Dallas, TX', lat: 32.78, lon: -96.8 }] }),
    )
    const client = createApiClient({ baseUrl: BASE, fetchImpl, readiness: ready() })
    const results = await client.searchPlaces('Dal las')
    expect(results[0]?.label).toBe('Dallas, TX')
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(`${BASE}/api/geocode/?q=Dal+las`)
  })
})
