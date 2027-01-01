'use client'

import { Map as MapLibre, type MapLibreMap } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ActiveEntity } from '../data/entitySpan'
import type { BBox } from '../lib/bbox'
import { mappedYear, type BorderYears } from '../map/borderFilter'
import { buildStyle } from '../map/mapStyle'
import PlateNotes from '../map/PlateNotes'
import { usePlate, type PlateHalf } from '../map/usePlate'
import type { RegionLayer } from '../read/regionLayers'
import type { ThemeId } from '../theme/themes'
import { otherSide, type Side } from './comparison'

/** How long the split waits for the second map's tiles before showing it anyway. */
const SHOW_AFTER = 4_000

interface Props extends Omit<PlateHalf, 'half'> {
  /** The reader's own map, which owns the camera and every gesture. */
  host: MapLibreMap
  half: Side
  /** The year on this map. */
  year: number
  theme: ThemeId
  bounds: BBox
  tilesetUrl: string
  borderYears?: BorderYears
  entities: readonly ActiveEntity[]
  layers: readonly RegionLayer[]
  /** Whether the split is on screen yet. */
  shown: boolean
  /** Handed the map once it has something to show, and null when it is gone. */
  onShown: (map: MapLibreMap | null) => void
  /** The browser would not give us a second map. */
  onFail: () => void
}

/**
 * The second map of a split: another year, seen through the reader's own camera.
 *
 * It is mounted *inside* the first map's canvas container, over its pins and
 * clipped at the divider, and takes no gestures of its own. That is what keeps
 * the two in step. The usual arrangement, two live maps each copying the other,
 * has to break its own feedback loop, and on a phone it falls apart: a pinch
 * with a finger on each half is two one-finger drags on two maps. Here every
 * touch on either half bubbles to the one map that listens, so there is one
 * camera, and copying goes one way.
 *
 * It lies over the first map rather than beside it, so the first is never
 * clipped or resized and leaving the split has nothing to put back.
 */
export default function ComparePlate({
  host, half, idle, onTouch, onBare, counterpart, year, theme, bounds, tilesetUrl, borderYears,
  entities, layers, shown, onShown, onFail,
}: Props) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<MapLibreMap | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Read once, for the reason MapCanvas gives: later changes are made in place.
  const opening = useRef({ tilesetUrl, year: mappedYear(year, borderYears) })
  const onShownRef = useRef(onShown)
  const onFailRef = useRef(onFail)
  useEffect(() => {
    onShownRef.current = onShown
    onFailRef.current = onFail
  })

  useEffect(() => {
    if (!container.current) return

    let instance: MapLibreMap
    try {
      instance = new MapLibre({
        container: container.current,
        style: buildStyle(opening.current.tilesetUrl, opening.current.year),
        center: host.getCenter(),
        zoom: host.getZoom(),
        minZoom: host.getMinZoom(),
        maxZoom: host.getMaxZoom(),
        // No `maxBounds`, and none of MapLibre's own either: the camera it copies
        // is already where it belongs, and a second opinion about where the edge
        // is pushed this half off East Asia, which lies near the end of the world.
        transformConstrain: (center, zoom) => ({ center, zoom }),
        renderWorldCopies: false,
        interactive: false,
        attributionControl: false,
      })
    } catch {
      // A device can refuse a second WebGL context. One map is still an atlas.
      onFailRef.current()
      return
    }
    map.current = instance

    /*
     * Drawn in the same frame as the map it follows.
     *
     * `move` fires while the first map is rendering its own frame. Copying the
     * camera alone would schedule this map's repaint for the next one, and at
     * sixty frames a second a map one frame behind is a visible tear along the
     * divider whenever the reader drags.
     */
    const follow = () => {
      instance.jumpTo({ center: host.getCenter(), zoom: host.getZoom() })
      instance.redraw()
    }
    host.on('move', follow)
    // The two are resized by separate observers, in no promised order.
    host.on('resize', follow)
    instance.on('resize', follow)

    let announced = false
    const show = () => {
      if (announced) return
      announced = true
      follow()
      onShownRef.current(instance)
    }
    const timer = setTimeout(show, SHOW_AFTER)
    instance.on('load', () => setReady(true))
    instance.once('idle', show)
    instance.on('error', (event) => setError(event.error?.message ?? 'map error'))

    // For the browser tests, as `__map` is; see the note in MapCanvas.
    Object.assign(window, { __beside: instance })

    return () => {
      clearTimeout(timer)
      host.off('move', follow)
      host.off('resize', follow)
      // Frees the WebGL context, the tiles and the workers' share of them.
      instance.remove()
      map.current = null
      Reflect.deleteProperty(window, '__beside')
      setReady(false)
      onShownRef.current(null)
    }
  }, [host])

  const { hovered, layerError } = usePlate(map, ready, {
    theme, bounds, entities, layers, borderYears, year, host, half, idle, onTouch, onBare, counterpart,
  })

  return (
    <>
      {createPortal(
        <div className="compare-plate" data-side={half} data-shown={shown} ref={container} />,
        host.getCanvasContainer(),
      )}
      <PlateNotes hovered={hovered} error={error} layerError={layerError} />
    </>
  )
}

/** Which half a mark on the map belongs to, by which map it was drawn on. */
export function sideOf(element: Element, home: Side): Side {
  return element.closest('.compare-plate') ? otherSide(home) : home
}
