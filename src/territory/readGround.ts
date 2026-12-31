import { loadTile } from '../map/archive'
import type { GroundPoint } from './point'
import type { Holding } from './sequence'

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

type Ring = readonly { x: number; y: number }[]

/** Whether a shape covers a point, holes and all, by counting the edges crossed. */
export function covers(rings: readonly Ring[], x: number, y: number): boolean {
  let inside = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[i]
      const b = ring[j]
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside
    }
  }
  return inside
}

/** Every territory of every year a tile draws over one point in it. */
export async function holdingsIn(
  tile: Uint8Array, u: number, v: number,
): Promise<Holding[]> {
  if (tile.length === 0) return []
  // The two parsers MapLibre itself is built on, fetched when first needed.
  const [{ VectorTile }, { PbfReader }] = await Promise.all([
    import('@mapbox/vector-tile'), import('pbf'),
  ])
  const layer = new VectorTile(new PbfReader(tile)).layers.borders
  if (!layer) return []

  const found: Holding[] = []
  for (let i = 0; i < layer.length; i += 1) {
    const feature = layer.feature(i)
    const { name, subject_to: subject, valid_from: from, valid_to: to } = feature.properties
    if (!Number.isInteger(from) || !Number.isInteger(to)) continue
    if (!covers(feature.loadGeometry(), u * layer.extent, v * layer.extent)) continue
    found.push({
      name: String(name ?? '').slice(0, MAX_NAME),
      subjectTo: String(subject ?? '').slice(0, MAX_NAME),
      from: Number(from),
      to: Number(to),
    })
  }
  return found
}

const remembered = new Map<string, Promise<Holding[]>>()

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
 */
export function readGround(archiveUrl: string, zoom: number, point: GroundPoint): Promise<Holding[]> {
  const key = `${archiveUrl} ${zoom} ${point.lat},${point.lng}`
  const known = remembered.get(key)
  if (known) return known

  const { x, y, u, v } = tileUnder(point, zoom)
  const reading = loadTile(
    { url: `pmtiles://${archiveUrl}/${zoom}/${x}/${y}`, type: 'arrayBuffer' }, new AbortController(),
  ).then(({ data }) => {
    if (!(data instanceof Uint8Array)) throw new Error('not a tile')
    return holdingsIn(data, u, v)
  })

  remembered.set(key, reading)
  reading.catch(() => remembered.delete(key))
  const oldest = remembered.keys().next().value
  if (remembered.size > REMEMBERED && oldest !== undefined) remembered.delete(oldest)
  return reading
}
