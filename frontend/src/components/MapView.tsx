import 'maplibre-gl/dist/maplibre-gl.css'

import type { FeatureCollection } from 'geojson'
import {
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type MapLayerMouseEvent,
} from 'maplibre-gl'
// MapLibre locates its worker relative to its own module, which a bundler
// moves; hand it the worker file's final URL instead.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useRef, useState } from 'react'

import type { Checkpoint, Route, TripPlan } from '../types/api'
import { formatDateTime, formatDuration } from '../utils/format'
import {
  boundsOf,
  checkpointFeatures,
  heatmapFeatures,
  positionAt,
  routeFeatures,
  routeLabelFeatures,
} from '../utils/geojson'
import { HEATMAP_COLOR, heatmapFilter, heatmapWeight } from '../utils/heatmapStyle'
import { averageRiskLabel, formatMilesShort, RISK_META, riskFactors, statusSummary } from '../utils/risk'
import type { HeatmapSettings } from './HeatmapControls'

setWorkerUrl(workerUrl)

export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

const SOURCES = {
  routes: 'routes',
  routeLabels: 'route-labels',
  checkpoints: 'checkpoints',
  heatmap: 'heatmap',
  truck: 'truck',
} as const
const LAYERS = {
  heatmap: 'weather-heatmap',
  routeCasing: 'route-casing',
  route: 'route-line',
  routeLabels: 'route-labels',
  checkpoints: 'checkpoint-circles',
  checkpointLabels: 'checkpoint-labels',
  truck: 'truck-position',
} as const

interface MapViewProps {
  plan: TripPlan | null
  selectedRoute: Route | null
  heatmap: HeatmapSettings
  onSelectRoute: (routeId: string) => void
  /** A checkpoint chosen outside the map (e.g. in the table): fly to it and open its popup. */
  focus?: CheckpointRef | null
  onSelectCheckpoint?: (checkpoint: CheckpointRef) => void
}

export interface CheckpointRef {
  routeId: string
  seq: number
}

function openPopup(
  map: MapLibreMap,
  popupRef: { current: Popup | null },
  lngLat: [number, number],
  content: HTMLElement,
) {
  popupRef.current?.remove()
  popupRef.current = new Popup({ maxWidth: '300px', closeButton: true })
    .setLngLat(lngLat)
    .setDOMContent(content)
    .addTo(map)
}

/** Small DOM builder: popups are built from text nodes only, never HTML strings. */
function element(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag)
  node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function definitionRows(rows: [string, string][]): HTMLElement {
  const list = element('dl', 'grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5')
  for (const [term, value] of rows) {
    list.append(element('dt', 'text-slate-500', term), element('dd', 'font-medium text-slate-900', value))
  }
  return list
}

const mileLabel = (miles: number) =>
  miles < 10 ? miles.toFixed(1) : Math.round(miles).toLocaleString('en-US')

function checkpointPopup(checkpoint: Checkpoint, route: Route): HTMLElement {
  const root = element('div', 'max-h-64 space-y-2 overflow-y-auto text-xs')
  const meta = RISK_META[checkpoint.final_risk]

  const header = element('div', 'flex items-center justify-between gap-3 pr-4')
  header.append(
    element('p', 'text-sm font-semibold', `${route.name} · Mile ${mileLabel(checkpoint.distance_miles)}`),
  )
  const chip = element('span', 'shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold', meta.label)
  if (checkpoint.final_risk === 'unknown') {
    chip.style.border = `1.5px dashed ${meta.color}`
    chip.style.color = meta.color
  } else {
    chip.style.background = meta.color
    chip.style.color = meta.onColor
  }
  header.append(chip)
  root.append(header)
  root.append(element('p', 'text-slate-600', `ETA ${formatDateTime(checkpoint.eta)} (model estimate)`))

  if (checkpoint.weather) {
    const { wind_mph, rain_in_hr, snow_in_hr } = checkpoint.weather
    root.append(
      definitionRows([
        ['Wind', `${wind_mph.toFixed(1)} mph · ${RISK_META[checkpoint.load_adjusted_wind_risk].label}`],
        ['Rain', `${rain_in_hr.toFixed(2)} in/hr · ${RISK_META[checkpoint.rain_risk].label}`],
        ['Snow', `${snow_in_hr.toFixed(2)} in/hr · ${RISK_META[checkpoint.snow_risk].label}`],
      ]),
    )
  }
  const factors = element('ul', 'list-disc space-y-0.5 pl-4 text-slate-700')
  for (const factor of riskFactors(checkpoint)) {
    const item = element(
      'li',
      factor === checkpoint.load_rule_applied ? 'font-semibold text-red-800' : '',
      factor,
    )
    factors.append(item)
  }
  root.append(factors)
  root.append(element('p', 'text-[11px] text-slate-500', 'Weather data by Open-Meteo.com (CC BY 4.0)'))
  return root
}

function routePopup(route: Route, plan: TripPlan): HTMLElement {
  const root = element('div', 'space-y-2 text-xs')
  const recommended = plan.recommendation.route_id === route.id
  const title = element('p', 'pr-4 text-sm font-semibold', route.name)
  if (recommended)
    title.append(element('span', 'ml-2 text-[11px] font-semibold text-emerald-700', 'Recommended'))
  root.append(title)
  if (route.source === 'detour') root.append(element('p', 'text-slate-500', 'Detour alternative'))
  const { metrics } = route
  root.append(
    definitionRows([
      ['Distance', formatMilesShort(route.distance_miles)],
      ['Travel time', formatDuration(route.duration_minutes)],
      ['Arrival', formatDateTime(route.arrival_time)],
      ['Severe', formatMilesShort(metrics.severe_miles)],
      ['High', formatMilesShort(metrics.high_miles)],
      ['Avg risk', averageRiskLabel(metrics.average_risk)],
      ...(route.summary ? ([['Via', route.summary]] as [string, string][]) : []),
    ]),
  )
  root.append(element('p', 'text-slate-600', statusSummary(route)))
  return root
}

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
  } catch {
    return false
  }
}

function addLayers(map: MapLibreMap) {
  map.addSource(SOURCES.heatmap, { type: 'geojson', data: EMPTY })
  map.addSource(SOURCES.routes, { type: 'geojson', data: EMPTY })
  map.addSource(SOURCES.routeLabels, { type: 'geojson', data: EMPTY })
  map.addSource(SOURCES.checkpoints, { type: 'geojson', data: EMPTY })
  map.addSource(SOURCES.truck, { type: 'geojson', data: EMPTY })

  map.addLayer({
    id: LAYERS.heatmap,
    type: 'heatmap',
    source: SOURCES.heatmap,
    paint: {
      'heatmap-weight': heatmapWeight('wind_mph', 0),
      'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 0.6, 9, 1.2],
      'heatmap-radius': ['interpolate', ['exponential', 2], ['zoom'], 3, 12, 6, 40, 9, 160],
      'heatmap-color': HEATMAP_COLOR,
      'heatmap-opacity': 0.8,
    },
    filter: heatmapFilter('wind_mph', 0),
  })
  map.addLayer({
    id: LAYERS.routeCasing,
    type: 'line',
    source: SOURCES.routes,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.9 },
  })
  map.addLayer({
    id: LAYERS.route,
    type: 'line',
    source: SOURCES.routes,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 0.9 },
  })
  map.addLayer({
    id: LAYERS.checkpoints,
    type: 'circle',
    source: SOURCES.checkpoints,
    paint: {
      // Unknown checkpoints are hollow grey, never filled with a risk colour.
      'circle-color': ['case', ['get', 'unknown'], '#ffffff', ['get', 'color']],
      'circle-stroke-color': ['case', ['get', 'unknown'], ['get', 'color'], '#ffffff'],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 4, 1, 8, 2],
    },
  })
  map.addLayer({
    id: LAYERS.checkpointLabels,
    type: 'symbol',
    source: SOURCES.checkpoints,
    minzoom: 7,
    layout: {
      'text-field': ['get', 'letter'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 10,
      'text-allow-overlap': true,
    },
    paint: { 'text-color': ['get', 'textColor'] },
  })
  map.addLayer({
    id: LAYERS.routeLabels,
    type: 'symbol',
    source: SOURCES.routeLabels,
    layout: {
      'text-field': ['get', 'label'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12,
      'text-line-height': 1.25,
      'text-anchor': 'bottom',
      'text-offset': [0, -0.6],
      // Route summaries are always shown, even over base-map place names.
      'text-allow-overlap': true,
    },
    paint: { 'text-color': ['get', 'color'], 'text-halo-color': '#ffffff', 'text-halo-width': 2.5 },
  })
  map.addLayer({
    id: LAYERS.truck,
    type: 'circle',
    source: SOURCES.truck,
    paint: {
      'circle-radius': 8,
      'circle-color': '#0b1526',
      'circle-stroke-color': '#facc15',
      'circle-stroke-width': 3,
    },
  })
}

export function MapView({
  plan,
  selectedRoute,
  heatmap,
  onSelectRoute,
  focus = null,
  onSelectCheckpoint,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef<Marker[]>([])
  const popupRef = useRef<Popup | null>(null)
  const selectRef = useRef(onSelectRoute)
  const selectCheckpointRef = useRef(onSelectCheckpoint)
  const planRef = useRef(plan)
  const [ready, setReady] = useState(false)
  const [failed] = useState(() => !supportsWebGL())

  useEffect(() => {
    selectRef.current = onSelectRoute
    selectCheckpointRef.current = onSelectCheckpoint
    planRef.current = plan
  })

  // Create the map once.
  useEffect(() => {
    const container = containerRef.current
    if (!container || failed) return
    let map: MapLibreMap
    try {
      map = new MapLibreMap({
        container,
        style: MAP_STYLE_URL,
        center: [-97, 38],
        zoom: 3.4,
        attributionControl: { compact: true },
      })
    } catch (error) {
      console.error('Map failed to initialise', error)
      return
    }
    mapRef.current = map
    map.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    map.addControl(new ScaleControl({ unit: 'imperial' }), 'bottom-left')

    const showPopup = (lngLat: [number, number], content: HTMLElement) =>
      openPopup(map, popupRef, lngLat, content)

    map.on('load', () => {
      addLayers(map)
      setReady(true)
    })
    map.on('click', LAYERS.route, (event: MapLayerMouseEvent) => {
      // A checkpoint on top of the line gets its own popup instead.
      if (map.queryRenderedFeatures(event.point, { layers: [LAYERS.checkpoints] }).length > 0) return
      const id = event.features?.[0]?.properties?.id
      const current = planRef.current
      const route = current?.routes.find((r) => r.id === id)
      if (!current || !route) return
      selectRef.current(route.id)
      showPopup([event.lngLat.lng, event.lngLat.lat], routePopup(route, current))
    })
    map.on('click', LAYERS.checkpoints, (event: MapLayerMouseEvent) => {
      const properties = event.features?.[0]?.properties
      const route = planRef.current?.routes.find((r) => r.id === properties?.routeId)
      const checkpoint = route?.checkpoints.find((c) => c.seq === properties?.seq)
      if (!route || !checkpoint) return
      selectRef.current(route.id)
      selectCheckpointRef.current?.({ routeId: route.id, seq: checkpoint.seq })
      showPopup([checkpoint.lon, checkpoint.lat], checkpointPopup(checkpoint, route))
    })
    for (const layer of [LAYERS.route, LAYERS.checkpoints]) {
      map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'))
      map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''))
    }
    return () => {
      map.remove()
      mapRef.current = null
      setReady(false)
    }
  }, [failed])

  // New plan: routes, checkpoints, heatmap data, endpoints and framing.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    popupRef.current?.remove()
    markersRef.current.forEach((marker) => marker.remove())
    markersRef.current = []
    ;(map.getSource(SOURCES.routes) as GeoJSONSource).setData(plan ? routeFeatures(plan) : EMPTY)
    ;(map.getSource(SOURCES.routeLabels) as GeoJSONSource).setData(plan ? routeLabelFeatures(plan) : EMPTY)
    ;(map.getSource(SOURCES.checkpoints) as GeoJSONSource).setData(checkpointFeatures(plan))
    ;(map.getSource(SOURCES.heatmap) as GeoJSONSource).setData(plan ? heatmapFeatures(plan.heatmap) : EMPTY)
    if (!plan) return
    const { origin, destination } = plan.input
    for (const [place, color] of [
      [origin, '#16a34a'],
      [destination, '#0b1526'],
    ] as const) {
      const marker = new Marker({ color })
        .setLngLat([place.lon, place.lat])
        .setPopup(new Popup({ offset: 24 }).setText(place.label))
        .addTo(map)
      markersRef.current.push(marker)
    }
    const wide = map.getContainer().clientWidth >= 768
    map.fitBounds(boundsOf(plan), {
      padding: wide ? { top: 40, bottom: 40, left: 40, right: 60 } : 24,
      duration: 600,
      maxZoom: 10,
    })
  }, [plan, ready])

  // Selected route: emphasis by paint, filter and sort order only.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const selected = selectedRoute?.id ?? ''
    const isSelected: ExpressionSpecification = ['==', ['get', 'id'], selected]
    const isSelectedCheckpoint: ExpressionSpecification = ['==', ['get', 'routeId'], selected]
    map.setPaintProperty(LAYERS.route, 'line-opacity', ['case', isSelected, 1, 0.45])
    map.setPaintProperty(LAYERS.route, 'line-width', ['case', isSelected, 6, 3])
    map.setLayoutProperty(LAYERS.route, 'line-sort-key', ['case', isSelected, 1, 0])
    map.setPaintProperty(LAYERS.routeLabels, 'text-opacity', ['case', isSelected, 1, 0.75])
    // Other routes' checkpoints stay visible but smaller and faded.
    map.setPaintProperty(LAYERS.checkpoints, 'circle-radius', [
      'interpolate',
      ['linear'],
      ['zoom'],
      4,
      ['case', isSelectedCheckpoint, 3.5, 2],
      7,
      ['case', isSelectedCheckpoint, 6, 3.5],
      10,
      ['case', isSelectedCheckpoint, 10, 5],
    ])
    map.setPaintProperty(LAYERS.checkpoints, 'circle-opacity', ['case', isSelectedCheckpoint, 1, 0.6])
    map.setPaintProperty(LAYERS.checkpoints, 'circle-stroke-opacity', ['case', isSelectedCheckpoint, 1, 0.6])
    map.setLayoutProperty(LAYERS.checkpoints, 'circle-sort-key', ['case', isSelectedCheckpoint, 1, 0])
    map.setFilter(LAYERS.checkpointLabels, isSelectedCheckpoint)
  }, [selectedRoute, ready])

  // Checkpoint picked outside the map.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready || !focus) return
    const route = planRef.current?.routes.find((r) => r.id === focus.routeId)
    const checkpoint = route?.checkpoints.find((c) => c.seq === focus.seq)
    if (!route || !checkpoint) return
    map.easeTo({ center: [checkpoint.lon, checkpoint.lat], zoom: Math.max(map.getZoom(), 7), duration: 600 })
    openPopup(map, popupRef, [checkpoint.lon, checkpoint.lat], checkpointPopup(checkpoint, route))
  }, [focus, ready])

  // Heatmap hour/variable: paint and filter only, the data stays on the GPU.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    map.setLayoutProperty(LAYERS.heatmap, 'visibility', heatmap.visible ? 'visible' : 'none')
    map.setFilter(LAYERS.heatmap, heatmapFilter(heatmap.variable, heatmap.hourIndex))
    map.setPaintProperty(LAYERS.heatmap, 'heatmap-weight', heatmapWeight(heatmap.variable, heatmap.hourIndex))
  }, [heatmap.visible, heatmap.variable, heatmap.hourIndex, ready])

  // Truck position at the selected forecast hour.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const hour = plan?.heatmap.hours[heatmap.hourIndex]
    const position = selectedRoute && hour ? positionAt(selectedRoute, Date.parse(hour)) : null
    ;(map.getSource(SOURCES.truck) as GeoJSONSource).setData(
      position
        ? {
            type: 'FeatureCollection',
            features: [
              { type: 'Feature', geometry: { type: 'Point', coordinates: position }, properties: {} },
            ],
          }
        : EMPTY,
    )
  }, [plan, selectedRoute, heatmap.hourIndex, ready])

  if (failed) {
    return (
      <div
        role="alert"
        className="flex h-full items-center justify-center bg-slate-200 p-6 text-center text-sm text-slate-700"
      >
        The map could not be displayed (WebGL is unavailable in this browser). Route details and checkpoints
        are still listed.
      </div>
    )
  }

  return <div ref={containerRef} className="h-full w-full" />
}
