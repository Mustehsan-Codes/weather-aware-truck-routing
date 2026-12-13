import { createReadiness, ServerUnavailableError } from './readiness'

function fakeClock() {
  let time = 0
  return {
    now: () => time,
    sleep: async (ms: number) => {
      time += ms
    },
  }
}

describe('createReadiness', () => {
  it('is ready immediately when the first health check passes', async () => {
    const readiness = createReadiness({ check: async () => true, ...fakeClock() })
    await readiness.waitUntilReady()
    expect(readiness.getState()).toBe('ready')
  })

  it('shows "starting" while the server wakes, then becomes ready', async () => {
    const results = [false, false, true]
    const states: string[] = []
    const readiness = createReadiness({ check: async () => results.shift() ?? true, ...fakeClock() })
    readiness.subscribe(() => states.push(readiness.getState()))
    await readiness.waitUntilReady()
    expect(states).toEqual(['starting', 'ready'])
  })

  it('treats thrown errors as "not ready yet"', async () => {
    let calls = 0
    const readiness = createReadiness({
      check: async () => {
        calls += 1
        if (calls === 1) throw new TypeError('Failed to fetch')
        return true
      },
      ...fakeClock(),
    })
    await readiness.waitUntilReady()
    expect(calls).toBe(2)
  })

  it('gives up after the timeout and can be retried', async () => {
    let up = false
    const readiness = createReadiness({
      check: async () => up,
      intervalMs: 5_000,
      timeoutMs: 120_000,
      ...fakeClock(),
    })
    await expect(readiness.waitUntilReady()).rejects.toBeInstanceOf(ServerUnavailableError)
    expect(readiness.getState()).toBe('unavailable')
    up = true
    await readiness.waitUntilReady()
    expect(readiness.getState()).toBe('ready')
  })

  it('polls every 5 seconds for up to 120 seconds', async () => {
    const check = vi.fn(async () => false)
    const readiness = createReadiness({ check, ...fakeClock() })
    await readiness.waitUntilReady().catch(() => undefined)
    expect(check).toHaveBeenCalledTimes(25) // t = 0, 5, …, 120 s
  })

  it('shares one check between simultaneous callers', async () => {
    const check = vi.fn(async () => true)
    const readiness = createReadiness({ check, ...fakeClock() })
    await Promise.all([readiness.waitUntilReady(), readiness.waitUntilReady()])
    expect(check).toHaveBeenCalledTimes(1)
  })
})
