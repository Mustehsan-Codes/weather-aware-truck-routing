import { parseConfig } from './config'

describe('parseConfig', () => {
  it('accepts an https URL and strips the trailing slash', () => {
    expect(parseConfig({ VITE_API_BASE_URL: 'https://api.example.com/', PROD: true })).toEqual({
      ok: true,
      config: { apiBaseUrl: 'https://api.example.com' },
    })
  })

  it('allows http for local development', () => {
    expect(parseConfig({ VITE_API_BASE_URL: 'http://localhost:8000', PROD: false }).ok).toBe(true)
    expect(parseConfig({ VITE_API_BASE_URL: 'http://127.0.0.1:8000', PROD: true }).ok).toBe(true)
  })

  it.each([
    [undefined, 'not set'],
    ['', 'not set'],
    ['api.example.com', 'not a valid absolute URL'],
    ['ftp://api.example.com', 'http or https'],
    ['http://api.example.com', 'https in production'],
    ['https://api.example.com/?x=1', 'query string'],
  ])('rejects %s in production', (value, message) => {
    const result = parseConfig({ VITE_API_BASE_URL: value, PROD: true })
    expect(result.ok).toBe(false)
    expect(result.ok ? '' : result.error).toContain(message)
  })
})
