import { render } from '@testing-library/react'

import { makePlan } from '../test/fixtures'
import type { HeatmapSettings } from './HeatmapControls'

const mapInstances: FakeMap[] = []

class FakeMap {
  handlers = new Map<string, () => void>()
  sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>()
  setPaintProperty = vi.fn()
  setLayoutProperty = vi.fn()
  setFilter = vi.fn()
  fitBounds = vi.fn()
  addControl = vi.fn()
  addLayer = vi.fn()
  remove = vi.fn()
  getCanvas = () => ({ style: {} })
  getContainer = () => ({ clientWidth: 1000 })
  options: unknown
  constructor(options: unknown) {
    this.options = options
    mapInstances.push(this)
  }
  on(event: string, layerOrHandler: unknown, handler?: () => void) {
    if (typeof layerOrHandler === 'function') this.handlers.set(event, layerOrHandler as () => void)
    else if (handler) this.handlers.set(`${event}:${String(layerOrHandler)}`, handler)
  }
  addSource(id: string) {
    this.sources.set(id, { setData: vi.fn() })
  }
  getSource(id: string) {
    return this.sources.get(id)
  }
}

class FakeMarker {
  setLngLat = () => this
  setPopup = () => this
  addTo = () => this
  remove = vi.fn()
}

class FakePopup {
  setText = () => this
}

vi.mock('maplibre-gl', () => ({
  Map: FakeMap,
  Marker: FakeMarker,
  Popup: FakePopup,
  NavigationControl: class {},
  ScaleControl: class {},
  setWorkerUrl: vi.fn(),
}))

const settings: HeatmapSettings = { visible: true, variable: 'wind_mph', hourIndex: 0, playing: false }

async function renderMap(hourIndex = 0, variable: HeatmapSettings['variable'] = 'wind_mph') {
  HTMLCanvasElement.prototype.getContext =
    (() => ({})) as unknown as typeof HTMLCanvasElement.prototype.getContext
  const { MapView } = await import('./MapView')
  const plan = makePlan()
  const view = render(
    <MapView plan={plan} selectedRoute={plan.routes[0] ?? null} heatmap={settings} onSelectRoute={vi.fn()} />,
  )
  const map = mapInstances.at(-1) as FakeMap
  map.handlers.get('load')?.()
  view.rerender(
    <MapView
      plan={plan}
      selectedRoute={plan.routes[0] ?? null}
      heatmap={{ ...settings, hourIndex, variable }}
      onSelectRoute={vi.fn()}
    />,
  )
  return { map, plan, view, MapView }
}

describe('MapView', () => {
  afterEach(() => {
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
  })

  it('uses the OpenFreeMap style with compact attribution', async () => {
    const { map } = await renderMap()
    expect(map.options).toMatchObject({
      style: 'https://tiles.openfreemap.org/styles/positron',
      attributionControl: { compact: true },
    })
  })

  it('uploads plan data once and frames the routes', async () => {
    const { map } = await renderMap()
    expect(map.sources.get('routes')?.setData).toHaveBeenCalledTimes(1)
    expect(map.sources.get('heatmap')?.setData).toHaveBeenCalledTimes(1)
    expect(map.fitBounds).toHaveBeenCalledTimes(1)
  })

  it('changes the forecast hour with paint and filter updates only', async () => {
    const { map } = await renderMap(2, 'rain_in_hr')
    expect(map.setFilter).toHaveBeenLastCalledWith('weather-heatmap', ['has', 'rain_in_hr_2'])
    const weightCall = map.setPaintProperty.mock.calls.filter(([, prop]) => prop === 'heatmap-weight').at(-1)
    expect(weightCall?.[2]).toEqual(expect.arrayContaining([['get', 'rain_in_hr_2']]))
    expect(map.sources.get('heatmap')?.setData).toHaveBeenCalledTimes(1)
  })

  it('emphasises the selected route', async () => {
    const { map } = await renderMap()
    expect(map.setPaintProperty).toHaveBeenCalledWith('route-line', 'line-width', [
      'case',
      ['==', ['get', 'id'], 'route-a'],
      6,
      3,
    ])
  })

  it('shows a fallback message without WebGL', async () => {
    HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext
    const { MapView } = await import('./MapView')
    const plan = makePlan()
    const { getByRole } = render(
      <MapView plan={plan} selectedRoute={null} heatmap={settings} onSelectRoute={vi.fn()} />,
    )
    expect(getByRole('alert')).toHaveTextContent('The map could not be displayed')
  })
})
