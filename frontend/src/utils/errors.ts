import type { ApiError } from '../services/apiClient'

/** Plain-language message for each error the API documents. */
export function describeError(error: ApiError): { title: string; message: string } {
  const wait = error.retryAfterSeconds ? ` Try again in about ${error.retryAfterSeconds} s.` : ''
  switch (error.code) {
    case 'invalid_input':
      return { title: 'Please check the trip details', message: error.message }
    case 'no_route_found':
      return { title: 'No truck route found', message: error.message }
    case 'too_many_checkpoints':
      return { title: 'Trip too long for this checkpoint spacing', message: error.message }
    case 'rate_limited':
    case 'weather_budget_exhausted':
      return { title: 'Too many requests right now', message: `${error.message}${wait}` }
    case 'server_busy':
      return { title: 'Routing service busy', message: `${error.message}${wait}` }
    case 'routing_unavailable':
      return {
        title: 'Routing service unavailable',
        message: 'The routing service could not be reached. Please try again shortly.',
      }
    case 'weather_unavailable':
      return {
        title: 'Weather service unavailable',
        message:
          'The weather service could not be reached, so routes can’t be assessed. Nothing is shown as safe.',
      }
    case 'upstream_timeout':
      return { title: 'A data provider timed out', message: 'Please try again shortly.' }
    default:
      return { title: 'Something went wrong', message: error.message }
  }
}
