import type { MapLibreMap } from 'maplibre-gl'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { atlasQuery, readAtlasLink, type AtlasLink } from '../atlas/atlasUrl'
import { yearOn } from '../compare/comparison'
import type { Region } from '../data/schemas'
import { measureInsets } from '../layout/measure'
import { nudge } from '../layout/safeArea'
import { contains } from '../lib/bbox'
import { cameraDuration } from '../lib/motion'
import { mappedYear } from '../map/borderFilter'
import type { BarePress } from '../map/usePlate'
import { useAtlas } from '../state/store'
import { groundPoint, samePoint, type GroundPoint } from './point'
import { answersIn, readGround, type GroundSource } from './readGround'
import { mapYears } from './sequence'
import { useGround } from './store'

/** How long a press waits to find out that it was half of a double one, which zooms. */
const DOUBLE_MS = 250

/** How far inside the clear area the mark is kept. */
const CLEARANCE = 24

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** The address of the atlas as it stands, with a point open or with somebody. */
function queryNow(more: Pick<AtlasLink, 'at' | 'entity'>): string {
  const { year, comparison } = useAtlas.getState()
  return atlasQuery({
    year: comparison ? yearOn('left', comparison, year) : year,
    beside: comparison ? yearOn('right', comparison, year) : undefined,
    ...more,
  })
}

const write = (how: 'pushState' | 'replaceState', state: unknown, query: string) =>
  window.history[how](state, '', window.location.pathname + query)

interface Options {
  region: Region | null
  archiveUrl: string | null
  range: { start: number; end: number } | null
  map: MapLibreMap | null
  /** Whether a figure's panel is on the screen. Not merely chosen: a year can hide them. */
  figureOpen: boolean
  /** Whether ground can be asked about now. Not on a tour, nor while following a life. */
  open: boolean
}

/**
 * Asking who held a place, and what that does to the atlas around it.
 *
 * The right column holds one thing, so a place and a figure take turns: opening
 * either closes the other, and each is a step in the history, so Back undoes it.
 *
 * A press on bare map does one thing at a time. With a figure or a list open it
 * puts that away, as it always has. With nothing open, or another place, it asks
 * about the land under it, and on the sea it closes the place. Just off a coast
 * the maps may still know whose shore it is, which takes a moment to find out.
 */
export function useTerritory({ region, archiveUrl, range, map, figureOpen, open }: Options) {
  const at = useGround((state) => state.at)
  const { stand, leave } = useGround.getState()
  const selectedId = useAtlas((state) => state.selectedId)

  const source = useMemo<GroundSource | null>(
    () => (region?.borderYears && archiveUrl ? {
      url: archiveUrl,
      zoom: region.maxZoom,
      years: region.borderYears,
      maps: mapYears(region.borderYears, region.borderChanges),
      bounds: region.bbox,
    } : null),
    [region, archiveUrl],
  )
  const bounds = region?.bbox
  const askable = open && source !== null

  /** Whether this visit added the history entry the place stands on. */
  const pushed = useRef(false)

  const ask = useCallback((point: GroundPoint | null): boolean => {
    if (!askable || !bounds || !point || !contains(bounds, point.lng, point.lat)) return false
    if (!useGround.getState().at) {
      // Settle the entry being left, then stand on a new one. From one place to
      // the next is the same entry, or Back would retrace every press.
      const { entity } = readAtlasLink(window.location.search)
      write('replaceState', window.history.state, queryNow({ entity }))
      write('pushState', { ground: true }, queryNow({ at: point }))
      pushed.current = true
    }
    useAtlas.getState().select(null)
    stand(point)
    return true
  }, [askable, bounds, stand])

  /** Puts the place away and leaves the year where the reader moved it. */
  const close = useCallback(() => {
    if (!useGround.getState().at) return
    leave()
    map?.getCanvas().focus({ preventScroll: true })
    if (pushed.current && window.history.state?.ground) {
      const { comparison, year } = useAtlas.getState()
      // The entry behind remembers the years it was left at, and everything that
      // reads an address on the way back will put them on. These come after.
      window.addEventListener('popstate', () => {
        useAtlas.getState().setComparison(comparison, year)
        write('replaceState', window.history.state, queryNow({}))
      }, { once: true })
      window.history.back()
    }
    pushed.current = false
  }, [leave, map])

  /** Whether the shore answers for a point the map being looked at puts in the sea. */
  const ashore = useCallback(async (point: GroundPoint | null): Promise<boolean> => {
    if (!source || !point || !contains(source.bounds, point.lng, point.lat)) return false
    const ground = await readGround(source, point)
    return answersIn(ground, mappedYear(useAtlas.getState().year, source.years))
  }, [source])

  // A press still waiting is dropped by whatever the reader does next: a double
  // press or a cluster moves the map, a pin opens somebody.
  const waiting = useRef<{ timer?: ReturnType<typeof setTimeout>; dropped: boolean } | null>(null)
  const drop = useCallback(() => {
    if (!waiting.current) return
    clearTimeout(waiting.current.timer)
    waiting.current.dropped = true
  }, [])
  useEffect(() => {
    if (!map) return
    map.on('dblclick', drop)
    map.on('movestart', drop)
    return () => {
      map.off('dblclick', drop)
      map.off('movestart', drop)
    }
  }, [map, drop])
  useEffect(() => drop, [askable, drop])
  useEffect(() => {
    if (selectedId !== null) drop()
  }, [selectedId, drop])

  const press = useCallback(({ lat, lng, land, closedList }: BarePress) => {
    drop()
    if (!askable || closedList || figureOpen) return
    const point = groundPoint(lat, lng)
    const mine: NonNullable<typeof waiting.current> = { dropped: false }
    waiting.current = mine
    const answers = land ? Promise.resolve(true) : ashore(point).catch(() => false)
    mine.timer = setTimeout(() => {
      void answers.then((yes) => { if (yes && !mine.dropped) ask(point) })
    }, DOUBLE_MS)
    // The sea puts the place away even when the press went on to move the map,
    // unless another press has been made since and has its own answer coming.
    void answers.then((yes) => { if (!yes && waiting.current === mine) close() })
  }, [askable, figureOpen, ask, ashore, close, drop])

  /** The same from the keyboard, which needs telling when there was nothing to ask about. */
  const aim = useCallback(async ({ lat, lng, land }: Pick<BarePress, 'lat' | 'lng' | 'land'>) => {
    const point = groundPoint(lat, lng)
    return (land || await ashore(point)) && ask(point)
  }, [ashore, ask])

  // A figure opened from anywhere, a pin or search or the list of who stood
  // near, takes the column. The place is left an entry behind them.
  const handedOver = at !== null && selectedId !== null
  useEffect(() => {
    if (!handedOver) return
    write('pushState', null, queryNow({ entity: selectedId }))
    pushed.current = false
    leave()
  }, [handedOver, selectedId, leave])

  // The store outlives a client-side navigation.
  useEffect(() => leave, [leave])

  useEffect(() => {
    if (!askable) return
    const onPopState = () => {
      const link = readAtlasLink(window.location.search)
      const now = useGround.getState().at
      const atlas = useAtlas.getState()
      if (samePoint(link.at, now)) return
      // Whichever entry this is, it was not reached by adding it.
      pushed.current = false
      if (link.at) {
        atlas.select(null)
        stand(link.at)
      } else {
        leave()
        atlas.select(link.entity ?? null)
      }
      if (link.year !== undefined && range) atlas.setYear(clamp(link.year, range.start, range.end))
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [askable, range, stand, leave])

  /*
   * Brings the mark out from under whatever covers it, the new panel for one.
   *
   * Only as far as it takes: a place already in the clear does not move the map
   * at all. The panel calls it once its list is in, because on a phone the panel
   * is a sheet, and until then it is not as tall as it is going to be.
   */
  const reveal = useCallback(() => {
    // Already on its way somewhere the reader sent it.
    if (!map || !at || map.isMoving()) return
    const { x, y } = map.project([at.lng, at.lat])
    const { viewport, insets } = measureInsets({ right: true })
    const shift = nudge({ left: x, right: x, top: y, bottom: y }, viewport, insets, CLEARANCE)
    if (shift.x || shift.y) map.panBy([-shift.x, -shift.y], { duration: cameraDuration(500) })
  }, [map, at])

  return { at: open ? at : null, source: open ? source : null, ask, press, aim, close, reveal }
}
