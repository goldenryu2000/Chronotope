import type { Map as MapLibreMap } from 'maplibre-gl'
import type { Geometry, Position } from 'geojson'
import { measureInsets } from '../layout/measure'
import type { BorderYears } from '../map/borderFilter'
import { SOURCE_ID, SOURCE_LAYER } from '../map/mapStyle'
import { snapshotBefore } from './comparison'

/** A territory in the archive: who, when, and whether the reader can see it. */
export interface Ground {
  name: string
  /** Valid from this year until just before `to`, as the archive stores it. */
  from: number
  to: number
  /** Asked late and rarely: it decodes the shape. */
  inView: () => boolean
}

interface Ask {
  year: number
  changes: readonly number[]
  range: { start: number; end: number }
  years?: BorderYears
  /** What the map holds where it is looking, or null when it cannot say yet. */
  ground: readonly Ground[] | null
}

/**
 * A year worth putting beside this one.
 *
 * The nearest border change that alters what the reader is looking at: someone
 * zoomed in on Mexico at 1400 wants 1492, not a century in which only Burgundy
 * moved. A territory appearing or vanishing by name comes first, because a line
 * shifted by a few pixels is a change nobody would find.
 *
 * Forward in time first, since "what became of this" is the question a map of
 * one year raises. Back in time when nothing later differs.
 */
export function suggestYear({ year, changes, range, years, ground }: Ask): number {
  const later = changes.filter((change) => change > year && change <= range.end)
  const earlier: number[] = []
  for (let at = snapshotBefore(year, changes, range); at !== null;) {
    earlier.push(at)
    at = snapshotBefore(at, changes, range)
  }
  const candidates = [...later, ...earlier]

  if (ground) {
    // The year as the archive draws it: beyond its ends, the end.
    const here = years ? Math.min(years.last, Math.max(years.first, year)) : year
    const seen = new Map<Ground, boolean>()
    const inView = (item: Ground) => {
      if (!seen.has(item)) seen.set(item, item.inView())
      return seen.get(item)!
    }
    const at = (when: number) => ground.filter((item) => item.from <= when && item.to > when)
    const now = at(here)
    const names = (items: readonly Ground[]) => new Set(items.map((item) => item.name))
    const nowNames = names(now)

    for (const candidate of candidates) {
      const then = at(candidate)
      const thenNames = names(then)
      const gone = now.filter((item) => item.name && !thenNames.has(item.name))
      const come = then.filter((item) => item.name && !nowNames.has(item.name))
      if (gone.some(inView) || come.some(inView)) return candidate
    }
    for (const candidate of candidates) {
      const redrawn = ground.filter(
        (item) => (item.from <= here && item.to > here) !== (item.from <= candidate && item.to > candidate),
      )
      if (redrawn.some(inView)) return candidate
    }
  }

  // Nothing to go by, or nothing that changes here. The nearest change is still
  // the best offer, and with no changes at all a century either way is one: the
  // figures differ even where the borders do not, and the atlas says so.
  if (candidates.length > 0) return candidates[0]
  return year + 100 <= range.end ? year + 100 : Math.max(range.start, year - 100)
}

export type Box = readonly [west: number, south: number, east: number, north: number]

function* rings(geometry: Geometry): Generator<Position[]> {
  if (geometry.type === 'Polygon') yield* geometry.coordinates
  else if (geometry.type === 'MultiPolygon') for (const polygon of geometry.coordinates) yield* polygon
}

/** Whether a shape reaches into a box: an edge of it passes through, or the box is inside it. */
export function reaches(geometry: Geometry, [west, south, east, north]: Box): boolean {
  const x = (west + east) / 2
  const y = (south + north) / 2
  let inside = false
  for (const ring of rings(geometry)) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [ax, ay] = ring[i]
      const [bx, by] = ring[j]
      if (ax >= west && ax <= east && ay >= south && ay <= north) return true
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside
    }
  }
  return inside
}

/**
 * Every territory of every year in the tiles the map already holds.
 *
 * The archive carries all of time in each tile, so what 1920 looks like is
 * known before anyone asks for it. Nothing is fetched.
 */
export function groundInView(map: MapLibreMap): Ground[] {
  const { viewport, insets } = measureInsets({ half: null })
  const nw = map.unproject([insets.left, insets.top])
  const se = map.unproject([viewport.width - insets.right, viewport.height - insets.bottom])
  const box: Box = [nw.lng, se.lat, se.lng, nw.lat]

  return map.querySourceFeatures(SOURCE_ID, { sourceLayer: SOURCE_LAYER }).map((feature) => ({
    name: String(feature.properties.name ?? ''),
    from: Number(feature.properties.valid_from),
    to: Number(feature.properties.valid_to),
    // A getter that decodes the shape on first use, hence the function.
    inView: () => reaches(feature.geometry as Geometry, box),
  }))
}
