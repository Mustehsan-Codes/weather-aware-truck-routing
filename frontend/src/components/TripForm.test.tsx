import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { fakeClient, renderWithClient } from '../test/renderWithClient'
import type { Place } from '../types/api'
import { validateTrip } from '../utils/validation'
import { TripForm } from './TripForm'

const DALLAS: Place = { label: 'Dallas, Texas, United States', lat: 32.78, lon: -96.8 }
const HOUSTON: Place = { label: 'Houston, Texas, United States', lat: 29.76, lon: -95.37 }
const NOW = new Date('2026-12-14T10:00:00')

const searchPlaces = async (query: string) => (query.toLowerCase().startsWith('dal') ? [DALLAS] : [HOUSTON])

async function choosePlace(label: string, query: string) {
  const user = userEvent.setup()
  await user.type(screen.getByRole('combobox', { name: label }), query)
  const option = await screen.findByRole('option', { name: /Texas/ }, { timeout: 2000 })
  await user.click(option)
}

describe('validateTrip', () => {
  const base = { origin: DALLAS, destination: HOUSTON, departure: '2026-12-14T12:00', payload: '38000' }

  it('accepts a complete trip', () => {
    expect(validateTrip(base, NOW)).toEqual({})
  })

  it.each([
    [{ origin: null }, 'origin'],
    [{ destination: null }, 'destination'],
    [{ destination: DALLAS }, 'destination'],
    [{ departure: '' }, 'departure'],
    [{ departure: '2026-12-14T08:30' }, 'departure'],
    [{ departure: '2026-12-22T10:00' }, 'departure'],
    [{ payload: '' }, 'payload'],
    [{ payload: '0' }, 'payload'],
    [{ payload: '80001' }, 'payload'],
  ])('flags %o', (override, field) => {
    expect(validateTrip({ ...base, ...override }, NOW)).toHaveProperty(field)
  })
})

describe('TripForm', () => {
  it('labels the payload as cargo weight excluding the truck', () => {
    renderWithClient(<TripForm onSubmit={vi.fn()} busy={false} now={() => NOW} />)
    expect(screen.getByLabelText('Cargo weight (lb)')).toHaveAccessibleDescription(
      'Load only, excluding tractor and trailer. Used for the wind load rules.',
    )
  })

  it('shows errors and does not submit without chosen places', async () => {
    const onSubmit = vi.fn()
    renderWithClient(<TripForm onSubmit={onSubmit} busy={false} now={() => NOW} />)
    await userEvent.click(screen.getByRole('button', { name: 'Plan routes' }))
    expect(screen.getByText('Choose a starting place from the suggestions.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Origin' })).toHaveAttribute('aria-invalid', 'true')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('submits a request with an absolute UTC departure', async () => {
    const onSubmit = vi.fn()
    renderWithClient(
      <TripForm onSubmit={onSubmit} busy={false} now={() => NOW} />,
      fakeClient({ searchPlaces }),
    )
    await choosePlace('Origin', 'Dallas')
    await choosePlace('Destination', 'Houston')
    await userEvent.selectOptions(screen.getByLabelText('Weather checkpoint every'), '10')
    await userEvent.click(screen.getByRole('button', { name: 'Plan routes' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1))
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({
      origin: DALLAS,
      destination: HOUSTON,
      departure_time: new Date('2026-12-14T12:00').toISOString(),
      payload_weight_lb: 38000,
      checkpoint_interval_miles: 10,
    })
  })

  it('disables the button while a plan is running', () => {
    renderWithClient(<TripForm onSubmit={vi.fn()} busy now={() => NOW} />)
    expect(screen.getByRole('button', { name: 'Planning routes…' })).toBeDisabled()
  })
})
