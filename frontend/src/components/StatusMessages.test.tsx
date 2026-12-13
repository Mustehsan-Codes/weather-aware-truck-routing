import { render, screen } from '@testing-library/react'

import { ApiError } from '../services/apiClient'
import { describeError } from '../utils/errors'
import { ErrorBanner, ServerStatusChip } from './StatusMessages'

describe('status messages', () => {
  it('shows the cold-start chip', () => {
    render(<ServerStatusChip state="starting" onRetry={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent('Starting server (free tier, about 1 minute)…')
  })

  it.each([
    ['too_many_checkpoints', 422, 'Trip too long for this checkpoint spacing'],
    ['weather_budget_exhausted', 429, 'Too many requests right now'],
    ['server_busy', 503, 'Routing service busy'],
    ['weather_unavailable', 503, 'Weather service unavailable'],
    ['no_route_found', 422, 'No truck route found'],
  ])('describes %s', (code, status, title) => {
    expect(describeError(new ApiError(status, code, 'msg', undefined, 12)).title).toBe(title)
  })

  it('adds the retry wait when the server provides one', () => {
    render(<ErrorBanner error={new ApiError(429, 'weather_budget_exhausted', 'Busy.', undefined, 30)} />)
    expect(screen.getByRole('alert')).toHaveTextContent('Busy. Try again in about 30 s.')
  })

  it('never calls missing weather safe', () => {
    expect(describeError(new ApiError(503, 'weather_unavailable', 'x')).message).toContain(
      'Nothing is shown as safe',
    )
  })
})
