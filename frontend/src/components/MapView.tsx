import 'maplibre-gl/dist/maplibre-gl.css'

import type { FeatureCollection } from 'geojson'
import {
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLayerMouseEvent,
} from 'maplibre-gl'
// MapLibre locates its worker relative to its own module, which a bundler
// moves; hand it the worker file's final URL instead.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useRef, useState } from 'react'

import type { Checkpoint, Route, TripPlan } from '../types/api'
import { formatDateTime, formatMiles } from '../utils/format'
import { boundsOf, checkpointFeatures, heatmapFeatures, positionAt, routeFeatures } from '../utils/geojson'
import { HEATMAP_COLOR, heatmapFilter, heatmapWeight } from '../utils/heatmapStyle'
import { RISK_META } from '../utils/risk'
import type { HeatmapSettings } from './HeatmapControls'

setWorkerUrl(workerUrl)

export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }

const SOURCES = { routes: 'routes', checkpoints: 'checkpoints', heatmap: 'heatmap', truck: 'truck' } as const
const LAYERS = {
  heatmap: 'weather-heatmap',
  routeCasing: 'route-casing',
  route: 'route-line',
  checkpoints: 'checkpoint-circles',
  checkpointLabels: 'checkpoint-labels',
  truck: 'truck-position',
} as const

interface MapViewProps {
  plan: TripPlan | null
  selectedRoute: Route | null
  heatmap: HeatmapSettings
  onSelectRoute: (routeId: string) => void
}

/** Popup content built with DOM nodes (text only), never from HTML strings. */
function popupContent(checkpoint: Checkpoint, route: Route): HTMLElement {
  const root = document.createElement('div')
  root.className = 'text-xs space-y-1 max-w-64'
  const add = (tag: string, text: string, className = '') => {
    const element = document.createElement(tag)
    element.textContent = text
    if (className) element.className = className
    root.appendChild(element)
    return element
  }
  const meta = RISK_META[checkpoint.final_risk]
  add('p', `${route.name} · mile ${formatMiles(checkpoint.distance_miles)}`, 'font-semibold text-sm')
  add('p', `ETA ${formatDateTime(checkpoint.eta)} (model estimate)`)
  add('p', `Risk: ${meta.label}`, 'font-semibold')
  if (checkpoint.weather) {
    const { wind_mph, rain_in_hr, snow_in_hr } = checkpoint.weather
    add(
      'p',
      `Wind ${wind_mph.toFixed(1)} mph · Rain ${rain_in_hr.toFixed(2)} in/hr · Snow ${snow_in_hr.toFixed(2)} in/hr`,
    )
    add(
      'p',
      `Wind ${RISK_META[checkpoint.wind_risk].label} · Rain ${RISK_META[checkpoint.rain_risk].label} · Snow ${RISK_META[checkpoint.snow_risk].label}`,
    )
  } else {
    add('p', 'Not assessed: weather unavailable', 'text-slate-600')
  }
  if (checkpoint.load_rule_applied) add('p', checkpoint.load_rule_applied, 'font-semibold text-red-800')
  const list = document.createElement('ul')
  list.className = 'list-disc pl-4 text-slate-600'
  for (const reason of checkpoint.reasons) {
    const item = document.createElement('li')
    item.textContent = reason
    list.appendChild(item)
  }
  root.appendChild(list)
  add('p', 'Weather data by Open-Meteo.com (CC BY 4.0)', 'text-slate-500')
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
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 3.5, 7, 6, 10, 10],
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

export function MapView({ plan, selectedRoute, heatmap, onSelectRoute }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<MapLibreMap | null>(null)
  const markersRef = useRef<Marker[]>([])
  const selectRef = useRef(onSelectRoute)
  const routeRef = useRef(selectedRoute)
  const [ready, setReady] = useState(false)
  const [failed] = useState(() => !supportsWebGL())

  useEffect(() => {
    selectRef.current = onSelectRoute
    routeRef.current = selectedRoute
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

    map.on('load', () => {
      addLayers(map)
      setReady(true)
    })
    map.on('click', LAYERS.route, (event: MapLayerMouseEvent) => {
      const id = event.features?.[0]?.properties?.id
      if (typeof id === 'string') selectRef.current(id)
    })
    map.on('click', LAYERS.checkpoints, (event: MapLayerMouseEvent) => {
      const seq = event.features?.[0]?.properties?.seq
      const route = routeRef.current
      const checkpoint = route?.checkpoints.find((c) => c.seq === seq)
      if (!route || !checkpoint) return
      new Popup({ maxWidth: '280px', closeButton: true })
        .setLngLat([checkpoint.lon, checkpoint.lat])
        .setDOMContent(popupContent(checkpoint, route))
        .addTo(map)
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

  // New plan: routes, heatmap data, endpoints and framing.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    markersRef.current.forEach((marker) => marker.remove())
    markersRef.current = []
    ;(map.getSource(SOURCES.routes) as GeoJSONSource).setData(plan ? routeFeatures(plan) : EMPTY)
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
    // Leave room for the heatmap panel (top-left) and legend (bottom) on wide maps.
    const wide = map.getContainer().clientWidth >= 768
    map.fitBounds(boundsOf(plan), {
      padding: wide
        ? { top: 50, bottom: 70, left: 360, right: 60 }
        : { top: 230, bottom: 40, left: 30, right: 30 },
      duration: 600,
      maxZoom: 10,
    })
  }, [plan, ready])

  // Selected route: emphasis and its checkpoints.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const selected = selectedRoute?.id ?? ''
    map.setPaintProperty(LAYERS.route, 'line-opacity', ['case', ['==', ['get', 'id'], selected], 1, 0.45])
    map.setPaintProperty(LAYERS.route, 'line-width', ['case', ['==', ['get', 'id'], selected], 6, 3])
    map.setLayoutProperty(LAYERS.route, 'line-sort-key', ['case', ['==', ['get', 'id'], selected], 1, 0])
    ;(map.getSource(SOURCES.checkpoints) as GeoJSONSource).setData(checkpointFeatures(selectedRoute))
  }, [selectedRoute, ready])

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
