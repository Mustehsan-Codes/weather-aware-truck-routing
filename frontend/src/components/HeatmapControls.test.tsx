import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'

import { makePlan } from '../test/fixtures'
import { HeatmapControls, type HeatmapSettings } from './HeatmapControls'

const plan = makePlan()

function Harness({ initial, spy }: { initial: HeatmapSettings; spy?: (s: HeatmapSettings) => void }) {
  const [settings, setSettings] = useState(initial)
  return (
    <HeatmapControls
      heatmap={plan.heatmap}
      settings={settings}
      onChange={(next) => {
        spy?.(next)
        setSettings(next)
      }}
    />
  )
}

const initial: HeatmapSettings = { visible: true, variable: 'wind_mph', hourIndex: 0, playing: false }

describe('HeatmapControls', () => {
  it('labels the slider with the forecast offset and local time', () => {
    render(<Harness initial={initial} />)
    const slider = screen.getByRole('slider', { name: 'Forecast hour' })
    expect(slider).toHaveAttribute('max', '2')
    fireEvent.change(slider, { target: { value: '2' } })
    expect(slider.getAttribute('aria-valuetext')).toMatch(/^Forecast \+2 h · \w{3} \d{2}:\d{2}/)
    expect(screen.getByText(/^Forecast \+2 h/, { selector: 'p' })).toBeInTheDocument()
  })

  it('reports how many points have no data for the hour', () => {
    render(<Harness initial={initial} />)
    expect(screen.getByText(/1 of 2 points unavailable for this hour \(not drawn\)/)).toBeInTheDocument()
  })

  it('switches variable and shows its thresholds', () => {
    render(<Harness initial={initial} />)
    fireEvent.change(screen.getByLabelText('Heatmap variable'), { target: { value: 'snow_in_hr' } })
    expect(
      screen.getByText(/Colour bands start at 0.5 \(moderate\), 1 \(high\), 2 \(severe\) and 3 in\/hr/),
    ).toBeInTheDocument()
  })

  it('plays through the hours and wraps around', () => {
    vi.useFakeTimers()
    const spy = vi.fn()
    render(<Harness initial={{ ...initial, hourIndex: 1 }} spy={spy} />)
    fireEvent.click(screen.getByRole('button', { name: 'Play forecast animation' }))
    act(() => vi.advanceTimersByTime(700))
    act(() => vi.advanceTimersByTime(700))
    expect(spy.mock.calls.map(([s]) => (s as HeatmapSettings).hourIndex)).toEqual([1, 2, 0])
    fireEvent.click(screen.getByRole('button', { name: 'Pause forecast animation' }))
    vi.useRealTimers()
  })

  it('credits Open-Meteo next to the heatmap', () => {
    render(<Harness initial={initial} />)
    expect(screen.getByRole('link', { name: 'Open-Meteo.com' })).toBeInTheDocument()
  })
})
