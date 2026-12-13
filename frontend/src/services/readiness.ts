/**
 * Waits for the API to be reachable. The free hosting tier sleeps after idle
 * time and takes about a minute to wake; while it wakes, the host may answer
 * with an HTML holding page, a network error or a 5xx. All of these mean
 * "starting", not "failed", until the overall timeout passes.
 */

export type ServerState = 'checking' | 'starting' | 'ready' | 'unavailable'

export interface ReadinessOptions {
  check: (signal: AbortSignal) => Promise<boolean>
  intervalMs?: number
  timeoutMs?: number
  attemptTimeoutMs?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

export class ServerUnavailableError extends Error {
  constructor() {
    super('The server did not start in time.')
    this.name = 'ServerUnavailableError'
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export function createReadiness(options: ReadinessOptions) {
  const {
    check,
    intervalMs = 5_000,
    timeoutMs = 120_000,
    attemptTimeoutMs = 10_000,
    now = Date.now,
    sleep = defaultSleep,
  } = options
  let state: ServerState = 'checking'
  let pending: Promise<void> | null = null
  const listeners = new Set<() => void>()

  const setState = (next: ServerState) => {
    if (next === state) return
    state = next
    listeners.forEach((listener) => listener())
  }

  const attempt = async (): Promise<boolean> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), attemptTimeoutMs)
    try {
      return await check(controller.signal)
    } catch {
      return false
    } finally {
      clearTimeout(timer)
    }
  }

  const run = async () => {
    const deadline = now() + timeoutMs
    let first = true
    for (;;) {
      if (await attempt()) {
        setState('ready')
        return
      }
      if (first) {
        setState('starting')
        first = false
      }
      if (now() + intervalMs > deadline) {
        setState('unavailable')
        throw new ServerUnavailableError()
      }
      await sleep(intervalMs)
    }
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** Resolves once the server answers; shared by every caller. */
    waitUntilReady(): Promise<void> {
      if (state === 'ready') return Promise.resolve()
      if (!pending) {
        if (state === 'unavailable') setState('checking')
        pending = run().finally(() => {
          pending = null
        })
      }
      return pending
    },
  }
}

export type Readiness = ReturnType<typeof createReadiness>
