import { act, fireEvent, screen } from '@testing-library/react'

import { SEARCH_DEBOUNCE_MS } from '../hooks/useLocationSearch'
import { fakeClient, renderWithClient } from '../test/renderWithClient'
import type { Place } from '../types/api'
import { LocationField } from './LocationField'

const PLACES: Place[] = [
  { label: 'Austin, Texas', lat: 30.27, lon: -97.74 },
  { label: 'Austin, Minnesota', lat: 43.67, lon: -92.97 },
]

describe('LocationField', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  async function typeQuery(value: string) {
    const input = screen.getByRole('combobox', { name: 'Origin' })
    fireEvent.focus(input)
    fireEvent.change(input, { target: { value } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS)
    })
    return input
  }

  it('debounces search and ignores queries shorter than 3 characters', async () => {
    const searchPlaces = vi.fn(async () => PLACES)
    renderWithClient(
      <LocationField label="Origin" value={null} onChange={vi.fn()} />,
      fakeClient({ searchPlaces }),
    )
    await typeQuery('Au')
    expect(searchPlaces).not.toHaveBeenCalled()
    await typeQuery('Aus')
    expect(searchPlaces).toHaveBeenCalledTimes(1)
    expect(searchPlaces).toHaveBeenCalledWith('Aus', expect.any(AbortSignal))
    expect(screen.getAllByRole('option')).toHaveLength(2)
  })

  it('supports keyboard selection', async () => {
    const onChange = vi.fn()
    renderWithClient(
      <LocationField label="Origin" value={null} onChange={onChange} />,
      fakeClient({ searchPlaces: async () => PLACES }),
    )
    const input = await typeQuery('Austin')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringMatching(/-1$/))
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith(PLACES[1])
    expect(input).toHaveValue('Austin, Minnesota')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('clears the chosen place when the text is edited', async () => {
    const onChange = vi.fn()
    renderWithClient(<LocationField label="Origin" value={PLACES[0] ?? null} onChange={onChange} />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Origin' }), { target: { value: 'Austin, Tex' } })
    expect(onChange).toHaveBeenCalledWith(null)
  })

  it('tells the user when search is unavailable', async () => {
    const searchPlaces = vi.fn(async () => {
      throw new Error('down')
    })
    renderWithClient(
      <LocationField label="Origin" value={null} onChange={vi.fn()} />,
      fakeClient({ searchPlaces }),
    )
    await typeQuery('Austin')
    expect(screen.getByText('Place search is unavailable right now.')).toBeInTheDocument()
  })
})
