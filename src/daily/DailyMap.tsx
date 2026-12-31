'use client'

import {
  addProtocol, AttributionControl, Map as MapLibre, type GeoJSONSource, type MapLibreMap,
  Marker, NavigationControl,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Protocol } from 'pmtiles'
import { useEffect, useRef, useState } from 'react'
import type { FeatureCollection } from 'geojson'
import { configureMaplibreWorker } from '../lib/maplibre-worker'
import { cameraDuration } from '../lib/motion'
import { borderFilter, mappedYear, type BorderYears } from '../map/borderFilter'
import {
  applyThemePaint, BORDER_LAYER_IDS, buildStyle, FILL_LAYER_ID, SOURCE_ID, SOURCE_LAYER,
} from '../map/mapStyle'
import { token } from '../theme/themes'

/*
 * The atlas's borders with nothing on them but the reader's own marks.
 *
 * Not `MapCanvas`: that is driven by the atlas's store and carries pins,
 * layers, plates and a dock this page has none of. What the two must agree on
 * (the style, the year filter, the theme) is imported, so a border looks the
 * same in both.
 *
 * The next two lines are `MapCanvas`'s own, for the reasons given there.
 * Registering the protocol again when a reader goes from here to an atlas
 * replaces the handler with an identical one.
 */
configureMaplibreWorker()
addProtocol('pmtiles', new Protocol().tile)

export interface Point {
  lng: number
  lat: number
}

/** A guess already made, with an arrow towards the answer while it is unknown. */
export interface Mark extends Point {
  number: number
  degrees: number | null
}

interface Props {
  tilesetUrl: string
  center: [number, number]
  maxZoom: number
  borderYears?: BorderYears
  year: number
  pin: Point | null
  /** Absent once the place is settled, and the map only looks. */
  onPin?: (point: Point) => void
  marks: readonly Mark[]
  /** The answer, once it may be shown. */
  truth: Point | null
  /** Whose land the pin stands on in the year drawn, or null. */
  onTerritory: (name: string | null) => void
}

const LINES_ID = 'guess-lines'

/** A step of the pin by keyboard, in pixels, so zooming in makes it finer. */
const STEP_PX = 24
const FINE_STEP_PX = 4
const STEPS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

/** How near the edge the pin may get before the map moves to keep it in view. */
const EDGE_PX = 48

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** Lines from each guess to the answer. Nothing until there is one. */
function linesTo(truth: Point | null, marks: readonly Mark[]): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: truth === null ? [] : marks.map((mark) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[mark.lng, mark.lat], [truth.lng, truth.lat]] },
    })),
  }
}

/** An element MapLibre can place. No `position` in its CSS; see `.pin` in MapCanvas.css. */
function mark(className: string, text = ''): HTMLElement {
  const element = document.createElement('div')
  element.className = className
  element.textContent = text
  return element
}

/**
 * Hidden from assistive technology: where the pin stands is said in words
 * beside the map. After construction, because MapLibre labels every marker
 * "Map marker" as it makes it.
 */
function hush(marker: Marker): Marker {
  const element = marker.getElement()
  element.setAttribute('aria-hidden', 'true')
  element.removeAttribute('aria-label')
  element.removeAttribute('role')
  element.removeAttribute('tabindex')
  return marker
}

/** The named territory under a point, as drawn. Null off screen, at sea and where the corpus is silent. */
function territoryAt(map: MapLibreMap, point: Point) {
  return map
    .queryRenderedFeatures(map.project([point.lng, point.lat]), { layers: [FILL_LAYER_ID] })
    .find((feature) => typeof feature.properties.name === 'string' && feature.properties.name !== '')
}

export default function DailyMap({
  tilesetUrl, center, maxZoom, borderYears, year, pin, onPin, marks, truth, onTerritory,
}: Props) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibreMap | null>(null)
  const pinMarker = useRef<Marker | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(false)

  const drawnYear = mappedYear(year, borderYears)

  // What the map's own listeners need, always as of the last render. They are
  // bound once, and re-creating the map for a new handler would drop its tiles.
  const latest = useRef({ pin, onPin, onTerritory, truth })
  useEffect(() => {
    latest.current = { pin, onPin, onTerritory, truth }
  })
  const opening = useRef({ tilesetUrl, center, maxZoom, drawnYear })

  useEffect(() => {
    const box = container.current
    if (!box) return
    const start = opening.current

    let instance: MapLibreMap
    try {
      instance = new MapLibre({
        container: box,
        style: buildStyle(start.tilesetUrl, start.drawnYear),
        center: start.center,
        // The whole world across, whatever the screen. MapLibre draws it 512px
        // wide at zoom 0 and will go below that on a phone.
        zoom: clamp(Math.log2(Math.max(box.clientWidth, box.clientHeight) / 512), -1, 2),
        minZoom: -1,
        maxZoom: start.maxZoom,
        pitchWithRotate: false,
        dragRotate: false,
        renderWorldCopies: false,
        attributionControl: false,
        // The arrow keys move the pin here, not the map.
        keyboard: false,
      })
    } catch {
      // No WebGL. The year, the clues and the words still work, but nothing can be pinned.
      queueMicrotask(() => setError(true))
      return
    }
    map.current = instance
    instance.touchZoomRotate.disableRotation()
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    instance.addControl(new AttributionControl({
      compact: true,
      customAttribution:
        'Borders: <a href="https://github.com/aourednik/historical-basemaps">historical-basemaps</a> (GPL-3.0) · <a href="/credits">Credits</a>',
    }), 'bottom-left')

    // `application`, because the arrow keys mean something here that a screen
    // reader would otherwise keep for itself.
    const canvas = instance.getCanvas()
    canvas.setAttribute('role', 'application')
    canvas.setAttribute('aria-label', 'Map. Arrow keys move the pin, with Shift for small steps. Plus and minus zoom.')

    instance.on('load', () => {
      instance.addSource(LINES_ID, { type: 'geojson', data: linesTo(null, []) })
      instance.addLayer({
        id: LINES_ID,
        type: 'line',
        source: LINES_ID,
        paint: { 'line-color': token('--map-guess-line'), 'line-width': 1.5, 'line-dasharray': [2, 2] },
      })
      setReady(true)
    })
    instance.on('error', (event) => {
      console.error(event.error)
      setError(true)
    })

    instance.on('click', (event) => {
      latest.current.onPin?.({ lng: event.lngLat.lng, lat: event.lngLat.lat })
    })

    /*
     * Asked when the map has settled, not when the year changes: the answer is
     * read off the drawn borders, and a drag of the timeline passes through
     * hundreds of years nobody stopped at.
     */
    instance.on('idle', () => {
      const { pin: at, truth: answer } = latest.current
      const point = answer ?? at
      const found = point ? territoryAt(instance, point) : undefined
      latest.current.onTerritory(found ? String(found.properties.name) : null)

      if (answer && found?.id !== undefined) {
        // The atlas's own hover tint, held on the land they stood in.
        instance.setFeatureState({ source: SOURCE_ID, sourceLayer: SOURCE_LAYER, id: found.id }, { hover: true })
      }
    })

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === '+' || event.key === '=') instance.zoomIn({ duration: cameraDuration(200) })
      else if (event.key === '-') instance.zoomOut({ duration: cameraDuration(200) })
      else {
        const step = STEPS[event.key]
        const { pin: at, onPin: place } = latest.current
        if (!step || !place) return
        const from = instance.project(at ? [at.lng, at.lat] : instance.getCenter())
        const size = event.shiftKey ? FINE_STEP_PX : STEP_PX
        // The first press puts the pin down where the reader is looking.
        const next = at
          ? instance.unproject([from.x + step[0] * size, from.y + step[1] * size])
          : instance.getCenter()
        const point = { lng: clamp(next.lng, -180, 180), lat: clamp(next.lat, -84, 84) }
        place(point)

        const { x, y } = instance.project([point.lng, point.lat])
        const outside = x < EDGE_PX || y < EDGE_PX
          || x > box.clientWidth - EDGE_PX || y > box.clientHeight - EDGE_PX
        if (outside) instance.easeTo({ center: [point.lng, point.lat], duration: cameraDuration(250) })
      }
      event.preventDefault()
    }
    canvas.addEventListener('keydown', onKeyDown)

    // For the browser tests, as `MapCanvas` does and for the same reason.
    Object.assign(window, { __map: instance })

    return () => {
      canvas.removeEventListener('keydown', onKeyDown)
      instance.remove()
      map.current = null
      pinMarker.current = null
      setReady(false)
    }
  }, [])

  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return
    const filter = borderFilter(drawnYear)
    for (const id of BORDER_LAYER_IDS) instance.setFilter(id, filter)
  }, [drawnYear, ready])

  // The theme lives on <html>, and MapLibre cannot follow CSS on its own.
  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return
    const repaint = () => {
      applyThemePaint(instance)
      instance.setPaintProperty(LINES_ID, 'line-color', token('--map-guess-line'))
    }
    repaint()
    const observer = new MutationObserver(repaint)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [ready])

  const movable = onPin !== undefined
  useEffect(() => {
    const instance = map.current
    if (!instance) return
    if (!pin) {
      pinMarker.current?.remove()
      pinMarker.current = null
      return
    }
    if (!pinMarker.current) {
      const marker = hush(new Marker({ element: mark('daily-pin'), anchor: 'bottom' })
        .setLngLat([pin.lng, pin.lat]).addTo(instance))
      marker.on('dragend', () => {
        const { lng, lat } = marker.getLngLat()
        latest.current.onPin?.({ lng: clamp(lng, -180, 180), lat })
      })
      pinMarker.current = marker
    }
    pinMarker.current.setLngLat([pin.lng, pin.lat]).setDraggable(movable)
    pinMarker.current.getElement().dataset.settled = String(!movable)
    // Moving a marker redraws nothing, so ask for the frame that ends in `idle`.
    instance.triggerRepaint()
  }, [pin, movable])

  useEffect(() => {
    const instance = map.current
    if (!instance) return
    const placed = marks.map(({ lng, lat, number, degrees }) => {
      const element = mark('daily-mark', String(number))
      if (degrees !== null) {
        element.dataset.arrow = 'true'
        element.style.setProperty('--heading', `${degrees}deg`)
      }
      return hush(new Marker({ element, anchor: 'center' }).setLngLat([lng, lat]).addTo(instance))
    })
    if (truth) {
      placed.push(hush(new Marker({ element: mark('daily-truth'), anchor: 'center' })
        .setLngLat([truth.lng, truth.lat]).addTo(instance)))
    }
    return () => placed.forEach((marker) => marker.remove())
  }, [marks, truth])

  // The answer: lines to it, and a frame that holds it and every guess.
  useEffect(() => {
    const instance = map.current
    if (!instance || !ready || !truth) return
    instance.getSource<GeoJSONSource>(LINES_ID)?.setData(linesTo(truth, marks))
    const lngs = [truth, ...marks].map((point) => point.lng)
    const lats = [truth, ...marks].map((point) => point.lat)
    instance.fitBounds(
      [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
      { padding: EDGE_PX, maxZoom: 3.5, duration: cameraDuration(1100), essential: true },
    )
  }, [truth, marks, ready])

  return (
    <div className="daily-map" data-placing={movable}>
      <div className="daily-map__canvas" ref={container} />
      {error && (
        <p className="daily-map__error" role="alert">
          The map could not be drawn. Reloading the page may help.
        </p>
      )}
    </div>
  )
}
