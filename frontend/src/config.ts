export interface AppConfig {
  apiBaseUrl: string
}

export type ConfigResult = { ok: true; config: AppConfig } | { ok: false; error: string }

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1'])

/**
 * Validates build-time configuration. A missing or unsafe API URL stops the
 * app with a clear screen instead of sending requests to the wrong place.
 */
export function parseConfig(env: { VITE_API_BASE_URL?: string; PROD: boolean }): ConfigResult {
  const raw = env.VITE_API_BASE_URL?.trim()
  if (!raw) {
    return { ok: false, error: 'VITE_API_BASE_URL is not set.' }
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return { ok: false, error: `VITE_API_BASE_URL is not a valid absolute URL: "${raw}".` }
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    return { ok: false, error: 'VITE_API_BASE_URL must use http or https.' }
  }
  if (env.PROD && url.protocol !== 'https:' && !LOCAL_HOSTS.has(url.hostname)) {
    return { ok: false, error: 'VITE_API_BASE_URL must use https in production builds.' }
  }
  if (url.search || url.hash) {
    return { ok: false, error: 'VITE_API_BASE_URL must not contain a query string or fragment.' }
  }
  return { ok: true, config: { apiBaseUrl: url.href.replace(/\/+$/, '') } }
}

export const configResult = parseConfig({
  VITE_API_BASE_URL: import.meta.env.VITE_API_BASE_URL as string | undefined,
  PROD: import.meta.env.PROD,
})
