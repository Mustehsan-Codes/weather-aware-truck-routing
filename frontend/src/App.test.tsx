import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import App from './App'
import { ApiError } from './services/apiClient'
import { makePlan, makeRoute } from './test/fixtures'
import { fakeClient, renderWithClient } from './test/renderWithClient'
import type { Place } from './types/api'

const PLACES: Record<string, Place> = {
  dal: { label: 'Dallas, Texas', lat: 32.78, lon: -96.8 },
  hou: { label: 'Houston, Texas', lat: 29.76, lon: -95.37 },
}
const searchPlaces = async (query: string) => [PLACES[query.slice(0, 3).toLowerCase()] as Place]

async function fillAndSubmit() {
  const user = userEvent.setup()
  for (const [label, query] of [
    ['Origin', 'Dallas'],
    ['Destination', 'Houston'],
  ] as const) {
    await user.type(screen.getByRole('combobox', { name: label }), query)
    await user.click(await screen.findByRole('option', { name: /Texas/ }, { timeout: 2000 }))
  }
  await user.click(screen.getByRole('button', { name: 'Plan routes' }))
}

describe('App', () => {
  it('renders the planner and reports the server as ready', async () => {
    renderWithClient(<App />)
    expect(screen.getByRole('heading', { name: 'RouteWise Weather' })).toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'Plan a trip' })).toBeInTheDocument()
    expect(await screen.findByText('Server ready')).toBeInTheDocument()
  })

  it('plans a trip, shows the recommendation and switches the checkpoint table with the selected route', async () => {
    const plan = makePlan({ routes: [makeRoute('route-a'), makeRoute('route-b', 'partial')] })
    const planTrip = vi.fn(async () => plan)
    renderWithClient(<App />, fakeClient({ searchPlaces, planTrip }))
    await fillAndSubmit()

    expect(await screen.findByRole('heading', { name: 'Recommended: Route A' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Checkpoints · Route A' })).toBeInTheDocument()
    await userEvent.click(
      within(screen.getByRole('list', { name: 'Route options' })).getByRole('button', { name: /Route B/ }),
    )
    expect(screen.getByRole('heading', { name: 'Checkpoints · Route B' })).toBeInTheDocument()
    expect(planTrip).toHaveBeenCalledTimes(1)
  })

  it('explains API errors', async () => {
    const planTrip = vi.fn(async () => {
      throw new ApiError(422, 'too_many_checkpoints', 'This trip needs 412 weather samples.')
    })
    renderWithClient(<App />, fakeClient({ searchPlaces, planTrip }))
    await fillAndSubmit()
    const title = await screen.findByText('Trip too long for this checkpoint spacing')
    const alert = title.closest('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert).toHaveTextContent('This trip needs 412 weather samples.')
  })

  it('shows the weather outage notice with an unassessed route', async () => {
    const plan = makePlan({
      routes: [makeRoute('route-a', 'insufficient')],
      notices: [
        { code: 'weather_unavailable', message: 'Weather data could not be retrieved for part of the trip.' },
      ],
    })
    plan.recommendation = { ...plan.recommendation, status: 'insufficient_data', route_id: null }
    renderWithClient(<App />, fakeClient({ searchPlaces, planTrip: async () => plan }))
    await fillAndSubmit()
    await waitFor(() =>
      expect(
        screen.getByText('Weather data could not be retrieved for part of the trip.'),
      ).toBeInTheDocument(),
    )
    expect(screen.getByRole('heading', { name: 'No route can be recommended' })).toBeInTheDocument()
    expect(
      screen.getByText('Cannot be assessed: weather unavailable for 63% of the route.'),
    ).toBeInTheDocument()
  })
})
