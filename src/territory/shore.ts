import type { Holding } from './sequence'

/*
 * Reading a place the maps leave just off their coasts.
 *
 * The source's coastlines are rough, and rough differently from map to map. Two
 * of its 48 maps draw Athens; the rest put the nearest land 22 to 42 km away. So
 * a city is often in the sea, and a point drawn on some maps and not on others
 * has gaps in its history that are only bad drawing.
 *
 * The maps are what corrects the maps. Where one misses a place, the others say
 * whether it is by the sea at all, and whether the nearest shore is the same
 * land or somebody else's across the water. There is no true coastline here to
 * ask, so what the maps cannot settle between them is left blank.
 *
 * The numbers below were measured on the 243 places the three packs stand
 * figures on, 48 maps each: 11,664 readings, of which 1,833 miss.
 */

/**
 * How near a map must put its shore, in kilometres, to know the place at all.
 *
 * Of the places no map draws, the ones on a mainland mostly lie within 10. From
 * 10.1 come Macau and Singapore, undrawn and beside a shore that was not theirs.
 * Two figures on real mainland, 12 and 14 off, are given up for that.
 */
const NEAR_KM = 10

/** The furthest shore read at all. Athens needs 42. Past it the misses are islands. */
const FAR_KM = 45

/**
 * How many times nearer one holder's shore must be than the next one's.
 *
 * On the map of 1880 Abdera is 7 km from Bulgaria and 11 from the Ottomans, who
 * had it.
 */
const PLAINLY = 2

/**
 * The share of the maps that know a place which must put a shore on its land.
 *
 * On a strait they differ over which side is the nearer. Two in three put
 * Byzantium beside Asia and the rest beside Europe, which is no answer.
 */
const AGREED = 0.75

/** A place with no sea this near is inland, and what is blank there stays blank. */
const COAST_KM = 15

/** How finely a line over land is looked along for water. */
const STEP_KM = 1.5

/** How far two maps may differ on where one shore runs, before it is a strait. */
const SAME_SHORE_KM = 3

/** How far round a point `fromShore` needs its land: a rival to the furthest shore. */
export const REACH_KM = FAR_KM * PLAINLY

export interface Spot { x: number; y: number }
export type Ring = readonly Spot[]

/** Edges of a rectangle, in whatever units the shape inside it is in. */
export interface Box { left: number; top: number; right: number; bottom: number }

/** A territory, or the part of one in a tile, in kilometres from the point asked about. */
export interface Land extends Holding {
  rings: readonly Ring[]
  box: Box
}

/** What a map that misses the point says of it from the nearest shore. */
export interface ShoreHolding extends Holding {
  km: number
}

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

export function boxOf(rings: readonly Ring[]): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const ring of rings) {
    for (const { x, y } of ring) {
      box.left = Math.min(box.left, x)
      box.right = Math.max(box.right, x)
      box.top = Math.min(box.top, y)
      box.bottom = Math.max(box.bottom, y)
    }
  }
  return box
}

/** The nearest spot of a shape to the origin: along its edges, not only at their ends. */
export function nearestSpot(rings: readonly Ring[]): Spot & { km: number } {
  if (covers(rings, 0, 0)) return { x: 0, y: 0, km: 0 }
  let best = { x: 0, y: 0, km: Infinity }
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const a = ring[j]
      const dx = ring[i].x - a.x
      const dy = ring[i].y - a.y
      const length = dx * dx + dy * dy
      const along = length === 0 ? 0 : Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / length))
      const x = a.x + along * dx
      const y = a.y + along * dy
      const km = Math.hypot(x, y)
      if (km < best.km) best = { x, y, km }
    }
  }
  return best
}

interface Shore { land: Land; spot: Spot; km: number }

/** One map's land around the point, nearest first. */
interface Sheet { year: number; until: number; shores: Shore[]; km: number }

const isLand = ({ shores }: Sheet, x: number, y: number) => shores.some(({ land: { rings, box } }) =>
  x >= box.left && x <= box.right && y >= box.top && y <= box.bottom && covers(rings, x, y))

/** Whether a map draws sea close to the point, or the point itself in it. */
function seaNear(sheet: Sheet, plate: Box): boolean {
  if (sheet.km > 0) return true
  for (let km = COAST_KM / 5; km <= COAST_KM; km += COAST_KM / 5) {
    for (let turn = 0; turn < 16; turn += 1) {
      const x = km * Math.cos((turn * Math.PI) / 8)
      const y = km * Math.sin((turn * Math.PI) / 8)
      // Past the edge of the plate nothing is drawn, which does not make it sea.
      const onPlate = x > plate.left && x < plate.right && y > plate.top && y < plate.bottom
      if (onPlate && !isLand(sheet, x, y)) return true
    }
  }
  return false
}

/** Whether a map draws land all the way from where it puts the place to a shore. */
function joins(judge: Sheet, to: Spot): boolean {
  const from = judge.shores[0].spot
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  for (let km = STEP_KM; km < length - SAME_SHORE_KM; km += STEP_KM) {
    const part = km / length
    if (!isLand(judge, from.x + (to.x - from.x) * part, from.y + (to.y - from.y) * part)) return false
  }
  return true
}

const EVERYWHERE: Box = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }

/**
 * Who holds the point on the maps that leave it in the sea, from the nearest shore.
 *
 * Left out, and so still blank: a shore too far off, a place too few
 * maps know, one that is inland on most of them, a shore across water from it,
 * and one with another holder's nearly as close on the same land.
 *
 * What it cannot tell: an island that no map draws, within `NEAR_KM` of a
 * mainland, from a piece of that mainland; and land by the sea that a map left
 * undrawn from a coast it drew too far in.
 */
export function fromShore(
  lands: readonly Land[], maps: readonly number[], plate: Box = EVERYWHERE,
): ShoreHolding[] {
  const shores = lands.map((land): Shore => {
    const { km, ...spot } = nearestSpot(land.rings)
    return { land, spot, km }
  }).sort((a, b) => a.km - b.km)

  const sheets = maps.map((year, index): Sheet => {
    const drawn = shores.filter(({ land }) => land.from <= year && land.to > year)
    return { year, until: maps[index + 1] ?? year + 1, shores: drawn, km: drawn[0]?.km ?? Infinity }
  })

  const missed = sheets.filter(({ km }) => km > 0 && km <= FAR_KM)
  if (missed.length === 0) return []
  // The maps that have this place as land, or nearly. Too few and nothing is
  // known of it: one map runs Albania out to Corfu, which none of them draws.
  const judges = sheets.filter(({ km }) => km <= NEAR_KM)
  const drawn = sheets.filter(({ km }) => km === 0)
  if (drawn.length < 2 && judges.length * 2 < sheets.length) return []
  if (sheets.filter((sheet) => seaNear(sheet, plate)).length * 2 < sheets.length) return []

  return missed.flatMap((sheet) => {
    const [{ land, spot, km }] = sheet.shores
    if (judges.filter((judge) => joins(judge, spot)).length < judges.length * AGREED) return []
    const contested = sheet.shores.some((other) => other.land.name !== land.name
      && other.km < km * PLAINLY && judges.some((judge) => joins(judge, other.spot)))
    if (contested) return []
    return [{ name: land.name, subjectTo: land.subjectTo, from: sheet.year, to: sheet.until, km }]
  })
}
