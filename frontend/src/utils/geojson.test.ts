import { makeCheckpoint, makePlan, makeRoute } from '../test/fixtures'
import {
  boundsOf,
  checkpointFeatures,
  heatmapFeatures,
  heatmapKey,
  positionAt,
  routeFeatures,
  routeLabelFeatures,
  unavailablePointCount,
} from './geojson'
import { heatmapFilter, heatmapWeight } from './heatmapStyle'

describe('heatmapFeatures', () => {
  it('flattens every hour into properties and omits missing values instead of writing 0', () => {
    const plan = makePlan()
    const collection = heatmapFeatures(plan.heatmap)
    expect(collection.features).toHaveLength(2)
    const [available, missing] = collection.features
    expect(available?.geometry.coordinates).toEqual([-96.8, 32.8])
    expect(available?.properties).toMatchObject({
      wind_mph_0: 10,
      wind_mph_2: 14,
      rain_in_hr_1: 0.1,
      snow_in_hr_0: 0,
    })
    expect(missing?.properties).toEqual({})
  })

  it('counts unavailable points per hour', () => {
    const { heatmap } = makePlan()
    expect(unavailablePointCount(heatmap, 'wind_mph', 0)).toBe(1)
  })
})

describe('heatmap style', () => {
  it('filters to points that have the selected hour', () => {
    expect(heatmapFilter('rain_in_hr', 7)).toEqual(['has', 'rain_in_hr_7'])
  })

  it('maps values to weights at the PDF risk thresholds', () => {
    expect(heatmapWeight('wind_mph', 3)).toEqual([
      'interpolate',
      ['linear'],
      ['get', heatmapKey('wind_mph', 3)],
      0,
      0,
      25,
      0.3,
      35,
      0.55,
      45,
      0.8,
      55,
      1,
    ])
    const snow = heatmapWeight('snow_in_hr', 0)
    expect(snow.slice(5)).toEqual([0.5, 0.3, 1, 0.55, 2, 0.8, 3, 1])
  })
})

describe('route and checkpoint features', () => {
  it('colours and records eligibility for each route', () => {
    const plan = makePlan({ routes: [makeRoute('route-a'), makeRoute('route-b', 'blocked')] })
    plan.recommendation.ranking = [
      { route_id: 'route-a', status: 'complete', tier: 0, eligible: true },
      { route_id: 'route-b', status: 'blocked', tier: 2, eligible: false },
    ]
    const features = routeFeatures(plan).features
    expect(features.map((f) => f.properties)).toEqual([
      { id: 'route-a', color: '#2563eb', eligible: true },
      { id: 'route-b', color: '#7c3aed', eligible: false },
    ])
  })

  it('places one summary label per route where it is furthest from the other routes', () => {
    const shared = [0, 1, 2, 3, 4].map((seq) => makeCheckpoint(seq))
    const apart = makeCheckpoint(2, 'low', { lat: 40, lon: -90 })
    const plan = makePlan({
      routes: [
        makeRoute('route-a', 'complete', { checkpoints: shared }),
        makeRoute('route-b', 'complete', {
          checkpoints: [shared[0], shared[1], apart, shared[3], shared[4]].filter((c) => c !== undefined),
        }),
      ],
    })
    const [, b] = routeLabelFeatures(plan).features
    expect(routeLabelFeatures(plan).features).toHaveLength(2)
    expect(b?.properties).toEqual({ id: 'route-b', color: '#7c3aed', label: 'Route B\n240 mi · 3 h 50 min' })
    expect(b?.geometry.coordinates).toEqual([-90, 40])
  })

  it("includes every route's checkpoints, tagged with their route and unique ids", () => {
    const plan = makePlan()
    const features = checkpointFeatures(plan).features
    const perRoute = plan.routes.map((r) => r.checkpoints.length)
    expect(features).toHaveLength(perRoute.reduce((a, b) => a + b, 0))
    expect(new Set(features.map((f) => f.properties.routeId))).toEqual(new Set(['route-a', 'route-b']))
    expect(new Set(features.map((f) => f.id)).size).toBe(features.length)
    expect(checkpointFeatures(null).features).toEqual([])
  })

  it('marks unknown checkpoints as hollow grey with a question mark', () => {
    const features = checkpointFeatures(makePlan({ routes: [makeRoute('route-a')] })).features
    const unknown = features.find((f) => f.properties.unknown)
    expect(unknown?.properties).toMatchObject({ risk: 'unknown', letter: '?', color: '#6b7280' })
    expect(features[0]?.properties).toMatchObject({ risk: 'low', letter: 'L', unknown: false })
  })

  it('computes bounds across all routes', () => {
    expect(boundsOf(makePlan())).toEqual([
      [-96.8, 29.76],
      [-95.37, 32.78],
    ])
  })
})

describe('positionAt', () => {
  const route = makeRoute('route-a', 'complete', {
    checkpoints: [makeCheckpoint(0), makeCheckpoint(1), makeCheckpoint(2)],
  })
  const eta = (i: number) => Date.parse(route.checkpoints[i]?.eta ?? '')

  it('interpolates between checkpoint arrival times', () => {
    const a = route.checkpoints[0]
    const b = route.checkpoints[1]
    const middle = positionAt(route, (eta(0) + eta(1)) / 2)
    expect(middle?.[0]).toBeCloseTo(((a?.lon ?? 0) + (b?.lon ?? 0)) / 2)
    expect(middle?.[1]).toBeCloseTo(((a?.lat ?? 0) + (b?.lat ?? 0)) / 2)
  })

  it('is empty before departure and after arrival', () => {
    expect(positionAt(route, eta(0) - 1)).toBeNull()
    expect(positionAt(route, eta(2) + 1)).toBeNull()
  })
})
