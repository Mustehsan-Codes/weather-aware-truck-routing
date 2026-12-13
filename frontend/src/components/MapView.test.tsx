import { render } from '@testing-library/react'

import { makePlan } from '../test/fixtures'
import type { HeatmapSettings } from './HeatmapControls'

const mapInstances: FakeMap[] = []

type Handler = (event?: unknown) => void

class FakeMap {
  handlers = new Map<string, Handler>()
  sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>()
  setPaintProperty = vi.fn()
  setLayoutProperty = vi.fn()
  setFilter = vi.fn()
  fitBounds = vi.fn()
  easeTo = vi.fn()
  getZoom = () => 5
  addControl = vi.fn()
  addLayer = vi.fn()
  remove = vi.fn()
  getCanvas = () => ({ style: {} })
  getContainer = () => ({ clientWidth: 1000 })
  queryRenderedFeatures = vi.fn(() => [])
  options: unknown
  constructor(options: unknown) {
    this.options = options
    mapInstances.push(this)
  }
  on(event: string, layerOrHandler: unknown, handler?: Handler) {
    if (typeof layerOrHandler === 'function') this.handlers.set(event, layerOrHandler as Handler)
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

const popups: FakePopup[] = []

class FakePopup {
  content: HTMLElement | null = null
  constructor() {
    popups.push(this)
  }
  setText = () => this
  setLngLat = () => this
  setDOMContent = (content: HTMLElement) => {
    this.content = content
    return this
  }
  addTo = () => this
  remove = vi.fn()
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

async function renderMap(
  hourIndex = 0,
  variable: HeatmapSettings['variable'] = 'wind_mph',
  onSelectRoute = vi.fn(),
) {
  HTMLCanvasElement.prototype.getContext =
    (() => ({})) as unknown as typeof HTMLCanvasElement.prototype.getContext
  const { MapView } = await import('./MapView')
  const plan = makePlan()
  const view = render(
    <MapView
      plan={plan}
      selectedRoute={plan.routes[0] ?? null}
      heatmap={settings}
      onSelectRoute={onSelectRoute}
    />,
  )
  const map = mapInstances.at(-1) as FakeMap
  map.handlers.get('load')?.()
  view.rerender(
    <MapView
      plan={plan}
      selectedRoute={plan.routes[0] ?? null}
      heatmap={{ ...settings, hourIndex, variable }}
      onSelectRoute={onSelectRoute}
    />,
  )
  return { map, plan, view, MapView, onSelectRoute }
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

  it("uploads every route's checkpoints once and styles the selection without re-uploading", async () => {
    const { map, plan, view, MapView } = await renderMap()
    const checkpoints = map.sources.get('checkpoints')?.setData
    expect(checkpoints).toHaveBeenCalledTimes(1)
    const uploaded = checkpoints?.mock.calls[0]?.[0] as { features: unknown[] }
    expect(uploaded.features).toHaveLength(plan.routes.reduce((n, r) => n + r.checkpoints.length, 0))

    view.rerender(
      <MapView
        plan={plan}
        selectedRoute={plan.routes[1] ?? null}
        heatmap={settings}
        onSelectRoute={vi.fn()}
      />,
    )
    expect(checkpoints).toHaveBeenCalledTimes(1)
    expect(map.setFilter).toHaveBeenLastCalledWith('checkpoint-labels', ['==', ['get', 'routeId'], 'route-b'])
    expect(map.setPaintProperty).toHaveBeenCalledWith('checkpoint-circles', 'circle-opacity', [
      'case',
      ['==', ['get', 'routeId'], 'route-b'],
      1,
      0.6,
    ])
  })

  it('selects a route and shows its summary when the line is clicked', async () => {
    const { map, onSelectRoute } = await renderMap()
    map.handlers.get('click:route-line')?.({
      point: { x: 1, y: 1 },
      lngLat: { lng: -96, lat: 31 },
      features: [{ properties: { id: 'route-b' } }],
    })
    expect(onSelectRoute).toHaveBeenCalledWith('route-b')
    const text = popups.at(-1)?.content?.textContent ?? ''
    expect(text).toContain('Route B')
    expect(text).toContain('240 mi')
    expect(text).toContain('3 h 50 min')
    expect(text).toContain('I-45')
  })

  it('opens a checkpoint popup for any route and selects that route', async () => {
    const { map, plan, onSelectRoute } = await renderMap()
    const checkpoint = plan.routes[1]?.checkpoints[1]
    map.handlers.get('click:checkpoint-circles')?.({
      features: [{ properties: { routeId: 'route-b', seq: checkpoint?.seq } }],
    })
    expect(onSelectRoute).toHaveBeenCalledWith('route-b')
    const text = popups.at(-1)?.content?.textContent ?? ''
    expect(text).toMatch(/^Route B · Mile \d+/)
    expect(text).not.toContain(' mi ·')
  })

  it('reports a clicked checkpoint so the table can highlight it', async () => {
    const { map, plan } = await renderMap()
    const onSelectCheckpoint = vi.fn()
    const { MapView } = await import('./MapView')
    render(
      <MapView
        plan={plan}
        selectedRoute={plan.routes[0] ?? null}
        heatmap={settings}
        onSelectRoute={vi.fn()}
        onSelectCheckpoint={onSelectCheckpoint}
      />,
    )
    const latest = mapInstances.at(-1) as FakeMap
    expect(latest).not.toBe(map)
    latest.handlers.get('click:checkpoint-circles')?.({
      features: [{ properties: { routeId: 'route-b', seq: 1 } }],
    })
    expect(onSelectCheckpoint).toHaveBeenCalledWith({ routeId: 'route-b', seq: 1 })
  })

  it('flies to a checkpoint picked outside the map and opens its popup', async () => {
    const { map, plan, view, MapView } = await renderMap()
    const checkpoint = plan.routes[0]?.checkpoints[1]
    view.rerender(
      <MapView
        plan={plan}
        selectedRoute={plan.routes[0] ?? null}
        heatmap={settings}
        onSelectRoute={vi.fn()}
        focus={{ routeId: 'route-a', seq: checkpoint?.seq ?? 1 }}
      />,
    )
    expect(map.easeTo).toHaveBeenCalledWith(
      expect.objectContaining({ center: [checkpoint?.lon, checkpoint?.lat], zoom: 7 }),
    )
    expect(popups.at(-1)?.content?.textContent).toMatch(/^Route A · Mile \d+/)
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
