'use client'

import type { LngLat, MapGeoJSONFeature, MapLibreMap, Point } from 'maplibre-gl'
import { useEffect, useRef, useState, type RefObject } from 'react'
import type { FeatureCollection } from 'geojson'
import type { Side } from '../compare/comparison'
import { activeAt, type ActiveEntity } from '../data/entitySpan'
import { LayerSchema } from '../data/schemas'
import type { BBox } from '../lib/bbox'
import type { RegionLayer } from '../read/regionLayers'
import { useAtlas } from '../state/store'
import { useGroundMark } from '../territory/useGroundMark'
import type { ThemeId } from '../theme/themes'
import { borderFilter, mappedYear, type BorderYears } from './borderFilter'
import { EntityMarkers } from './entityMarkers'
import { addLayerLine, layerLineId } from './layerPaint'
import {
  applyThemePaint, BORDER_LAYER_IDS, drawsLand, FILL_LAYER_ID, SOURCE_ID, SOURCE_LAYER,
} from './mapStyle'
import { addNeatline, repaintNeatline } from './neatline'
import type { Hovered } from './PlateNotes'

/**
 * Whether a layer belongs on the map right now.
 *
 * One rule, asked from two places: the effect that reacts to a toggle, and the
 * fetch that resolves some time after it. Written once because the two must
 * never disagree — a layer added by a fetch that answered the older question
 * would light itself back up after the reader had put it out.
 */
function isDrawn(layer: RegionLayer, year: number, lit: readonly string[]): boolean {
  return lit.includes(layer.slug) && year >= layer.valid.start && year <= layer.valid.end
}

/** A press on the map itself, and not on anything standing on it. */
export interface BarePress {
  lat: number
  lng: number
  /** Whether this map draws land there, in the year it is showing. */
  land: boolean
  /** Whether it put away a list of figures that was open. */
  closedList: boolean
}

/** What a map needs to know about the split it is half of. */
export interface PlateHalf {
  /** The half this map is seen in. Undefined when it has the screen to itself. */
  half?: Side
  /** Whether the timeline is moving the other half. */
  idle?: boolean
  /** The reader pressed something on this map. */
  onTouch?: () => void
  /** They pressed the bare map. See `src/territory`. */
  onBare?: (press: BarePress) => void
  /** The other map, and the year on it. */
  counterpart?: { map: MapLibreMap; year: number } | null
}

interface Options extends PlateHalf {
  theme: ThemeId
  /** The plate's edges. Read once. */
  bounds: BBox
  entities: readonly ActiveEntity[]
  layers: readonly RegionLayer[]
  borderYears?: BorderYears
  year: number
  /** The map that owns the camera, when this one only follows it. */
  host?: MapLibreMap
}

/**
 * Everything a map shows of one year: its borders, pins, lit layers and names.
 *
 * Apart from `MapCanvas` because a split map draws two of them. The camera, the
 * controls and the ways into other plates stay there: a reader has one of each
 * however many years are on the screen.
 */
export function usePlate(
  map: RefObject<MapLibreMap | null>,
  ready: boolean,
  {
    theme, bounds, entities, layers, borderYears, year, host, half, idle = false, onTouch,
    onBare, counterpart = null,
  }: Options,
): { hovered: Hovered | null; layerError: string | null } {
  const markers = useRef<EntityMarkers | null>(null)
  const hoveredFeature = useRef<string | number | null>(null)
  const edge = useRef(bounds)

  const selectedId = useAtlas((state) => state.selectedId)
  const select = useAtlas((state) => state.select)
  const [hovered, setHovered] = useState<Hovered | null>(null)
  /**
   * A layer that failed to load, kept apart from the map's own error.
   *
   * They used to share one slot, which rendered a missing route as "Could not
   * load borders", naming the wrong thing: the borders were fine.
   */
  const [layerError, setLayerError] = useState<string | null>(null)

  // Read by handlers bound once, which must see today's answer.
  const yearRef = useRef(year)
  const halfRef = useRef(half)
  const onTouchRef = useRef(onTouch)
  const onBareRef = useRef(onBare)
  const counterpartRef = useRef(counterpart)
  useEffect(() => {
    yearRef.current = year
    halfRef.current = half
    onTouchRef.current = onTouch
    onBareRef.current = onBare
    counterpartRef.current = counterpart
  })

  // Hover highlight. Bound once the style exists.
  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return

    // Vector-tile feature state is addressed by source *and* source layer;
    // omitting `sourceLayer` throws rather than silently missing, but only
    // when a feature is actually hovered.
    const featureRef = (id: string | number) =>
      ({ source: SOURCE_ID, sourceLayer: SOURCE_LAYER, id })

    const clear = () => {
      const previous = hoveredFeature.current
      if (previous !== null) {
        instance.setFeatureState(featureRef(previous), { hover: false })
        hoveredFeature.current = null
      }
      setHovered(null)
      instance.getCanvas().style.cursor = ''
    }

    /**
     * On a split map, whose year this is and who holds the same ground in the
     * other one. Both maps share a camera, so a point is a place on either.
     */
    const besideAt = (point: Point): Pick<Hovered, 'year' | 'beside'> => {
      const other = counterpartRef.current
      if (!other) return {}
      const [there] = other.map.queryRenderedFeatures(point, { layers: [FILL_LAYER_ID] })
      const name = String(there?.properties.name ?? '')
      return { year: yearRef.current, beside: name ? { year: other.year, name } : undefined }
    }

    const onMove = (event: { features?: MapGeoJSONFeature[]; originalEvent: MouseEvent; point: Point }) => {
      // Pins, clusters and the cluster list live inside the map's container,
      // so a pointer over them still reaches the map, which reports whatever
      // country lies underneath. What is drawn on top should hide what is
      // behind it: only the bare canvas highlights.
      if (event.originalEvent.target !== instance.getCanvas()) {
        clear()
        return
      }

      const feature = event.features?.[0]
      // Feature ids come from tippecanoe's `--use-attribute-for-id=fid`, which
      // carries the boundary row's ordinal into the tiles. Without an id there
      // is nothing to hang feature state on and the fill could not highlight.
      if (!feature || feature.id === undefined) return

      // Roughly 38% of upstream polygons carry no attributes at all — every
      // field null, not just the name. There is nothing to say about them, so
      // they neither highlight nor open a chip. Empty string, not null: MVT
      // has no null, and the build writes `coalesce(..., '')`.
      const props = feature.properties as { name?: string | null; subject_to?: string | null }
      if (!props.name) {
        clear()
        return
      }

      const next: Hovered = {
        name: props.name, subjectTo: props.subject_to ?? '', ...besideAt(event.point),
      }

      const previous = hoveredFeature.current
      if (previous === feature.id) {
        // Still the same territory here, but the pointer may have crossed a
        // frontier in the other year.
        setHovered((shown) => (shown?.beside?.name === next.beside?.name ? shown : next))
        return
      }
      if (previous !== null) instance.setFeatureState(featureRef(previous), { hover: false })

      instance.setFeatureState(featureRef(feature.id), { hover: true })
      hoveredFeature.current = feature.id

      setHovered(next)
      instance.getCanvas().style.cursor = 'pointer'
    }

    instance.on('mousemove', FILL_LAYER_ID, onMove)
    instance.on('mouseleave', FILL_LAYER_ID, clear)

    // Leaving the map for a UI overlay never fires the per-layer mouseleave,
    // which would otherwise strand the chip on screen.
    instance.on('mouseout', clear)

    return () => {
      instance.off('mousemove', FILL_LAYER_ID, onMove)
      instance.off('mouseleave', FILL_LAYER_ID, clear)
      instance.off('mouseout', clear)
    }
  }, [map, ready])

  /**
   * A year change is a repaint.
   *
   * Every era is already in the archive, tagged with the interval it is valid
   * for, so choosing a year is choosing a filter. No fetch, no debounce, no
   * pair of slots cross-fading while the next file arrives — all of which this
   * effect used to do, and all of which existed only because a year used to be
   * a file. `e2e/atlas.spec.ts` holds the falsifiable form of that claim: it
   * scrubs and asserts no request goes out.
   */
  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return

    const filter = borderFilter(mappedYear(year, borderYears))
    for (const id of BORDER_LAYER_IDS) instance.setFilter(id, filter)
  }, [map, year, borderYears, ready])

  const activeLayers = useAtlas((state) => state.activeLayers)
  /** Which layers have had their geometry fetched and added, by slug. */
  const addedLayers = useRef(new Set<string>())

  /*
   * A layer is drawn when the reader has lit it and the cursor is inside its
   * years.
   *
   * Two conditions, not one, and the second is why a lit layer can be invisible:
   * the Silk Road in 1900 is a claim nobody should be able to make by leaving a
   * checkbox on. The menu says which it is rather than silently unchecking.
   *
   * Geometry is fetched the first time a layer is actually needed and kept
   * afterwards. Removing the source on the way down would re-fetch on the next
   * toggle, and a route already in memory is a few kilobytes.
   */
  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return

    for (const layer of layers) {
      const wanted = isDrawn(layer, year, activeLayers)

      if (wanted && !addedLayers.current.has(layer.slug)) {
        // Marked before the fetch resolves, so a second render while it is in
        // flight does not start a second one.
        addedLayers.current.add(layer.slug)
        void (async () => {
          try {
            const response = await fetch(layer.artifactUrl)
            if (!response.ok) throw new Error(`HTTP ${response.status}`)
            const artifact = LayerSchema.parse(await response.json())
            // The map, not the one this run captured: the effect that started
            // the fetch may be several years out of date by now, and on unmount
            // there is nothing left to add to.
            const live = map.current
            if (!live) return
            addLayerLine(live, layer, artifact.features as FeatureCollection)
            // Asked again rather than assumed. The reader can scrub the year or
            // unlight the layer while its geometry is in flight, and the effect
            // run that would have corrected it saw no layer to correct.
            const lit = useAtlas.getState().activeLayers
            live.setLayoutProperty(
              layerLineId(layer.slug),
              'visibility',
              isDrawn(layer, yearRef.current, lit) ? 'visible' : 'none',
            )
            // A retry that worked clears the complaint the failure left.
            setLayerError(null)
          } catch (cause) {
            // Forgotten, so lighting it again retries rather than doing nothing.
            addedLayers.current.delete(layer.slug)
            setLayerError(`${layer.name} (${(cause as Error).message})`)
          }
        })()
        continue
      }

      if (instance.getLayer(layerLineId(layer.slug))) {
        instance.setLayoutProperty(
          layerLineId(layer.slug), 'visibility', wanted ? 'visible' : 'none',
        )
      }
    }
  }, [map, layers, activeLayers, year, ready])

  // Restyle in place on theme change rather than reloading the style, which
  // would drop the source and re-fetch every tile on screen.
  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return
    applyThemePaint(instance)
    repaintNeatline(instance)
  }, [map, theme, ready])

  // The plate's own edge, added once the style exists. A plate that reaches
  // all the way round draws none; see `addNeatline`.
  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return
    addNeatline(instance, edge.current)
  }, [map, ready])

  // The manager that draws the pins. It asks through refs, because the half it
  // is on and who listens change while it stands.
  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return

    const entityMarkers = new EntityMarkers(
      instance,
      (id) => {
        onTouchRef.current?.()
        select(id)
      },
      { host, half: () => halfRef.current, onTouch: () => onTouchRef.current?.() },
    )
    markers.current = entityMarkers

    // Clicking bare map dismisses the panel; marker clicks stop propagation.
    const onClick = (event: { originalEvent: MouseEvent; point: Point; lngLat: LngLat }) => {
      const closedList = entityMarkers.collapse()
      // A split map's second plate lies inside the first one's container, so a
      // click on it arrives here too. It is that plate's to answer.
      if (event.originalEvent.target !== instance.getCanvas()) return
      onTouchRef.current?.()
      onBareRef.current?.({
        lat: event.lngLat.lat, lng: event.lngLat.lng, land: drawsLand(instance, event.point), closedList,
      })
      select(null)
    }
    instance.on('click', onClick)

    return () => {
      instance.off('click', onClick)
      entityMarkers.destroy()
      markers.current = null
    }
  }, [map, ready, select, host])

  // One open list at a time across a split map: turning to the other half
  // closes this one's.
  useEffect(() => {
    if (idle) markers.current?.collapse()
  }, [idle])

  // `ready` belongs in these deps: when it flips true the manager above is
  // created, and without it this would not run again to populate the map.
  useEffect(() => {
    markers.current?.update(activeAt(entities, year), year, selectedId)
  }, [entities, year, selectedId, ready, host])

  useGroundMark(map, ready)

  return { hovered, layerError }
}
