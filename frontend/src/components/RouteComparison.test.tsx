import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { makeCheckpoint, makePlan, makeRoute } from '../test/fixtures'
import type { RecommendationStatus, TripPlan } from '../types/api'
import { statusSummary } from '../utils/risk'
import { CheckpointTable } from './CheckpointTable'
import { RecommendationPanel } from './RecommendationPanel'
import { RouteCards } from './RouteCards'

function planWith(
  status: RecommendationStatus,
  routeId: string | null,
  routes = makePlan().routes,
): TripPlan {
  const plan = makePlan({ routes })
  return {
    ...plan,
    recommendation: { ...plan.recommendation, status, route_id: routeId, explanation: 'Because.' },
  }
}

describe('RecommendationPanel', () => {
  it.each([
    ['recommended', 'route-a', 'Recommended: Route A', 'Because.'],
    [
      'provisional',
      'route-b',
      'Provisional pick: Route B',
      'Based on partial weather data. 25 mi could not be assessed',
    ],
    ['no_safe_route', null, 'No safe route', 'Every option crosses No Travel conditions.'],
    ['insufficient_data', null, 'No route can be recommended', 'Weather data could not be retrieved'],
  ] as const)('renders the %s outcome', (status, routeId, title, detail) => {
    render(<RecommendationPanel plan={planWith(status, routeId)} />)
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getByText('Because.', { exact: false })).toBeInTheDocument()
    expect(screen.getByText(detail, { exact: false })).toBeInTheDocument()
  })
})

describe('statusSummary', () => {
  it.each([
    ['complete', 'Fully assessed: weather checked along the whole route.'],
    ['partial', 'Partially assessed: 25 mi without weather data.'],
    ['blocked', 'Unsafe: No Travel conditions on 25 mi.'],
    ['insufficient', 'Cannot be assessed: weather unavailable for 63% of the route.'],
  ] as const)('describes %s routes', (status, text) => {
    expect(statusSummary(makeRoute('route-a', status))).toBe(text)
  })
})

describe('RouteCards', () => {
  const routes = [
    makeRoute('route-a', 'blocked'),
    makeRoute('route-b', 'complete', { source: 'detour' }),
    makeRoute('route-c', 'insufficient'),
  ]
  const plan = (() => {
    const base = planWith('recommended', 'route-b', routes)
    return {
      ...base,
      recommendation: {
        ...base.recommendation,
        ranking: [
          { route_id: 'route-b', status: 'complete', tier: 0, eligible: true },
          { route_id: 'route-a', status: 'blocked', tier: 2, eligible: false },
          { route_id: 'route-c', status: 'insufficient', tier: 3, eligible: false },
        ],
      },
    } satisfies TripPlan
  })()

  it('orders cards by ranking and marks recommendation, detours and ineligible routes', () => {
    render(<RouteCards plan={plan} selectedId="route-b" onSelect={vi.fn()} />)
    const cards = screen.getAllByRole('button')
    expect(cards.map((card) => within(card).getByText(/^Route [ABC]$/).textContent)).toEqual([
      'Route B',
      'Route A',
      'Route C',
    ])
    expect(within(cards[0] as HTMLElement).getByText('Recommended')).toBeInTheDocument()
    expect(within(cards[0] as HTMLElement).getByText('Detour alternative')).toBeInTheDocument()
    expect(within(cards[1] as HTMLElement).getByText('Blocked: No Travel')).toBeInTheDocument()
    expect(
      within(cards[1] as HTMLElement).getByText('Not eligible: crosses No Travel conditions'),
    ).toBeInTheDocument()
    expect(within(cards[2] as HTMLElement).getByText('Insufficient data')).toBeInTheDocument()
    expect(
      within(cards[2] as HTMLElement).getByText('Not eligible: too little weather data'),
    ).toBeInTheDocument()
    expect(cards[0]).toHaveAttribute('aria-pressed', 'true')
  })

  it('reports selection', async () => {
    const onSelect = vi.fn()
    render(<RouteCards plan={plan} selectedId="route-b" onSelect={onSelect} />)
    await userEvent.click(screen.getByRole('button', { name: /Route C/ }))
    expect(onSelect).toHaveBeenCalledWith('route-c')
  })
})

describe('CheckpointTable', () => {
  const route = makeRoute('route-a', 'partial', {
    checkpoints: [
      makeCheckpoint(0, 'low'),
      makeCheckpoint(1, 'severe', {
        weather: { wind_mph: 40, rain_in_hr: 0, snow_in_hr: 0, forecast_hour: '2026-12-14T15:00:00.000Z' },
        load_rule_applied: 'Wind 35–44 mph with a load over 40,000 lb is Severe',
        reasons: ['Wind 40 mph: High', 'Wind 35–44 mph with a load over 40,000 lb is Severe'],
      }),
      makeCheckpoint(2, 'unknown'),
    ],
  })

  it('shows unknown checkpoints as not assessed, never as low', () => {
    render(<CheckpointTable route={route} />)
    const row = screen.getByText('Weather unavailable').closest('tr') as HTMLElement
    expect(within(row).getByText('Not assessed')).toBeInTheDocument()
    expect(within(row).queryByText('Low')).not.toBeInTheDocument()
    expect(within(row).getByText('Weather service data unavailable for this location')).toBeInTheDocument()
  })

  it('credits Open-Meteo next to the data', () => {
    render(<CheckpointTable route={route} />)
    expect(screen.getByRole('link', { name: 'Open-Meteo.com' })).toHaveAttribute(
      'href',
      'https://open-meteo.com/',
    )
  })

  it('sorts by risk and filters by level', async () => {
    render(<CheckpointTable route={route} />)
    await userEvent.click(screen.getByRole('button', { name: 'Risk' }))
    const firstRow = screen.getAllByRole('row')[1] as HTMLElement
    expect(within(firstRow).getByText('Severe')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Risk' })).toHaveAttribute('aria-sort', 'descending')

    await userEvent.selectOptions(screen.getByLabelText('Show'), 'unknown')
    expect(screen.getAllByRole('row')).toHaveLength(2)
    expect(screen.getByText('Weather unavailable')).toBeInTheDocument()
  })

  it('lists only the factors above Low', () => {
    render(<CheckpointTable route={route} />)
    expect(screen.getByText('All factors Low')).toBeInTheDocument()
    expect(screen.getByText('Wind 40.0 mph: Severe')).toBeInTheDocument()
  })

  it('picks a checkpoint from the table, by mouse or keyboard, and marks the selected row', async () => {
    const onSelect = vi.fn()
    const { rerender } = render(<CheckpointTable route={route} onSelect={onSelect} />)
    await userEvent.click(screen.getByText('Weather unavailable'))
    expect(onSelect).toHaveBeenLastCalledWith(2)
    screen.getByRole('button', { name: 'Show mile 25 on the map' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(onSelect).toHaveBeenLastCalledWith(1)
    rerender(<CheckpointTable route={route} onSelect={onSelect} selectedSeq={1} />)
    expect(screen.getByRole('button', { name: 'Show mile 25 on the map' }).closest('tr')).toHaveClass(
      'bg-sky-100',
    )
  })

  it('highlights the load rule that changed the risk', () => {
    render(<CheckpointTable route={route} />)
    expect(screen.getByText('Wind 35–44 mph with a load over 40,000 lb is Severe')).toHaveClass(
      'font-semibold',
    )
  })
})
