import type { BorderYears } from '../map/borderFilter'
import { loadTile } from '../map/archive'
import { hasEdges, type BBox } from '../lib/bbox'
import type { GroundPoint } from './point'
import type { Holding } from './sequence'
import { boxOf, covers, fromShore, REACH_KM, type Box, type Land, type Ring } from './shore'

/** The archive to read, how close it goes, and the maps it was cut from. */
export interface GroundSource {
  url: string
  zoom: number
  years: BorderYears | undefined
  maps: readonly number[]
  /** The plate's edges, past which its archive draws nothing. */
  bounds: BBox
}

/** Who held a point, and on how many maps that had to be read from the shore. */
export interface Ground {
  holdings: Holding[]
  /** Null when every answer is from land drawn over the point itself. */
  ashore: { maps: number; km: number } | null
}

/** Names come from a file. Nothing in the source is a quarter of this. */
const MAX_NAME = 200

/** How many points to remember, so stepping back to one asks for nothing. */
const REMEMBERED = 32

/** The tile a point falls in, and how far across and down it, from 0 to 1. */
export function tileUnder({ lat, lng }: GroundPoint, zoom: number) {
  const scale = 2 ** zoom
  const phi = (lat * Math.PI) / 180
  const across = ((lng + 180) / 360) * scale
  const down = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * scale
  // The date line's far side is the last tile's edge, not a tile of its own.
  const x = Math.min(scale - 1, Math.floor(across))
  const y = Math.min(scale - 1, Math.max(0, Math.floor(down)))
  return { x, y, u: across - x, v: down - y }
}

/** As the rest of the atlas measures it, in `lib/geo.ts`. */
const EARTH_KM = 2 * Math.PI * 6371

/** A territory as one tile draws it, in the tile's own units. */
interface Drawn extends Holding {
  rings: readonly Ring[]
  extent: number
}

/** Every territory of every year in one tile. */
async function drawnIn(tile: Uint8Array): Promise<Drawn[]> {
  if (tile.length === 0) return []
  // The two parsers MapLibre itself is built on, fetched when first needed.
  const [{ VectorTile }, { PbfReader }] = await Promise.all([
    import('@mapbox/vector-tile'), import('pbf'),
  ])
  const layer = new VectorTile(new PbfReader(tile)).layers.borders
  if (!layer) return []

  const found: Drawn[] = []
  for (let i = 0; i < layer.length; i += 1) {
    const feature = layer.feature(i)
    const { name, subject_to: subject, valid_from: from, valid_to: to } = feature.properties
    if (!Number.isInteger(from) || !Number.isInteger(to)) continue
    found.push({
      name: String(name ?? '').slice(0, MAX_NAME),
      subjectTo: String(subject ?? '').slice(0, MAX_NAME),
      from: Number(from),
      to: Number(to),
      rings: feature.loadGeometry(),
      extent: layer.extent,
    })
  }
  return found
}

async function loadDrawn({ url, zoom }: GroundSource, x: number, y: number): Promise<Drawn[]> {
  const { data } = await loadTile(
    { url: `pmtiles://${url}/${zoom}/${x}/${y}`, type: 'arrayBuffer' }, new AbortController(),
  )
  if (!(data instanceof Uint8Array)) throw new Error('not a tile')
  return drawnIn(data)
}

/** What lies within reach of a point, in kilometres from it, across tile edges. */
async function landsAround(
  source: GroundSource, point: GroundPoint, own: readonly Drawn[],
): Promise<{ lands: Land[]; plate: Box }> {
  const scale = 2 ** source.zoom
  const { x, y, u, v } = tileUnder(point, source.zoom)
  // Mercator stretches with latitude. Taken as even over the distances asked
  // about here, which at 60 degrees is out by a fortieth at the very edge.
  const tileKm = (EARTH_KM * Math.cos((point.lat * Math.PI) / 180)) / scale
  const reach = REACH_KM / tileKm

  const tiles: Promise<Land[]>[] = []
  for (let column = Math.floor(x + u - reach); column <= Math.floor(x + u + reach); column += 1) {
    for (let row = Math.max(0, Math.floor(y + v - reach)); row <= Math.min(scale - 1, Math.floor(y + v + reach)); row += 1) {
      const drawn = column === x && row === y
        ? Promise.resolve(own) : loadDrawn(source, (column + scale) % scale, row)
      tiles.push(drawn.then((all) => all.flatMap(({ rings, extent, ...holding }) => {
        const placed = rings.map((ring) => ring.map((spot) => ({
          x: (column - x - u + spot.x / extent) * tileKm,
          y: (row - y - v + spot.y / extent) * tileKm,
        })))
        const box = boxOf(placed)
        const near = box.left <= REACH_KM && box.right >= -REACH_KM
          && box.top <= REACH_KM && box.bottom >= -REACH_KM
        return near ? [{ ...holding, rings: placed, box }] : []
      })))
    }
  }

  const [west, south, east, north] = source.bounds
  const corner = (lat: number, lng: number) => {
    const at = tileUnder({ lat, lng }, source.zoom)
    return { x: (at.x + at.u - x - u) * tileKm, y: (at.y + at.v - y - v) * tileKm }
  }
  const [first, last] = [corner(north, west), corner(south, east)]
  // A plate that goes all the way round has no left or right to fall off.
  const edged = hasEdges(source.bounds)
  return {
    lands: (await Promise.all(tiles)).flat(),
    plate: {
      left: edged ? first.x : -Infinity, right: edged ? last.x : Infinity, top: first.y, bottom: last.y,
    },
  }
}

async function read(source: GroundSource, point: GroundPoint): Promise<Ground> {
  const { x, y, u, v } = tileUnder(point, source.zoom)
  const own = await loadDrawn(source, x, y)
  const holdings = own
    .filter(({ rings, extent }) => covers(rings, u * extent, v * extent))
    .map(({ name, subjectTo, from, to }): Holding => ({ name, subjectTo, from, to }))

  // Most land is drawn on every map, and then there is nothing more to ask.
  const missed = (year: number) => !holdings.some(({ from, to }) => from <= year && to > year)
  if (!source.maps.some(missed)) return { holdings, ashore: null }

  const { lands, plate } = await landsAround(source, point, own)
  const shore = fromShore(lands, source.maps, plate).filter(({ from }) => missed(from))
  if (shore.length === 0) return { holdings, ashore: null }
  return {
    holdings: [
      ...holdings, ...shore.map(({ name, subjectTo, from, to }) => ({ name, subjectTo, from, to })),
    ],
    ashore: { maps: shore.length, km: Math.max(...shore.map(({ km }) => km)) },
  }
}

const remembered = new Map<string, Promise<Ground>>()

/**
 * Who held a point, in every year at once.
 *
 * Read from the archive's closest tile whatever the map is showing, and not
 * from the tiles already loaded. Those would cost nothing, but they are drawn
 * coarser the further out the reader is, so the answer would change as they
 * zoomed in. Measured against the uncut boundaries at 1,500 points on land, 3.6%
 * of them get some map wrong from the tiles the world opens on, and 0.8% from
 * the closest, all beside a border. That tile holds all of time like any other,
 * and nine in ten are under five kilobytes.
 *
 * Where some map leaves the point in the sea, the tiles beside it are read too
 * if they are within reach, and the nearest shore answers if it can. `shore.ts`
 * has the rule.
 */
export function readGround(source: GroundSource, point: GroundPoint): Promise<Ground> {
  const key = `${source.url} ${source.zoom} ${point.lat},${point.lng}`
  const known = remembered.get(key)
  if (known) return known

  const reading = read(source, point)
  remembered.set(key, reading)
  reading.catch(() => remembered.delete(key))
  const oldest = remembered.keys().next().value
  if (remembered.size > REMEMBERED && oldest !== undefined) remembered.delete(oldest)
  return reading
}

/** Whether anybody, or any shape at all, answers for the point in a year the maps draw. */
export const answersIn = ({ holdings }: Ground, drawn: number): boolean =>
  holdings.some(({ from, to }) => from <= drawn && to > drawn)
