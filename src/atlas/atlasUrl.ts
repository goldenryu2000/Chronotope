import { isSlug } from '../data/schemas'
import { parsePoint, writePoint, type GroundPoint } from '../territory/point'

/**
 * Where an atlas address says to stand: `?year=-350&entity=plato`.
 *
 * Only a year and a figure, and one of two things more. `?year=1914&beside=1920`
 * is a split map, 1914 on the left and 1920 on the right. `?entity=plato&stage=3`
 * is how far along their journey (`src/lives`). In a figure's place there can be
 * a point on the ground, `?at=48.21,16.37`, latitude first (`src/territory`). The pack and the region are the path, and the
 * camera is left to the plate: a link names a moment and who to open, not a
 * zoom that was only ever right on the screen it was copied from.
 */
export interface AtlasLink {
  year?: number
  /** The year on the right of a split map. `year` is then the left's. */
  beside?: number
  entity?: string
  /** Which stage of that figure's journey, from 1. Nothing without the figure. */
  stage?: number
  /** Whose history is open, when it is a place's and nobody's. */
  at?: GroundPoint
}

/** A plain signed year, as the store keeps it. There is no year 0. */
const YEAR = /^-?\d{1,6}$/

/** A stage as it is written: no sign, no leading zero, and no life has a hundred. */
const STAGE = /^[1-9]\d?$/

/**
 * Reads the address, dropping whatever is not a year or a slug.
 *
 * A bad value is ignored rather than refused: a mistyped year still opens the
 * atlas, on its own opening year. Clamping into the pack's range is left to the
 * caller, which is the only one that knows it.
 */
export function readAtlasLink(search: string): AtlasLink {
  const params = new URLSearchParams(search)
  const link: AtlasLink = {}

  const year = readYear(params.get('year'))
  if (year !== null) link.year = year

  const beside = readYear(params.get('beside'))
  if (beside !== null) link.beside = beside

  const entity = params.get('entity')
  if (entity !== null && isSlug(entity)) link.entity = entity

  const stage = params.get('stage')
  if (stage !== null && link.entity && STAGE.test(stage)) link.stage = Number(stage)
  // One or the other: a map follows someone or stands in two years, never both.
  if (link.stage !== undefined) delete link.beside

  // One panel, so one subject. Somebody named wins: it is the older address.
  const at = parsePoint(params.get('at'))
  if (at && !link.entity) link.at = at

  return link
}

const readYear = (text: string | null): number | null =>
  text !== null && YEAR.test(text) && Number(text) !== 0 ? Number(text) : null

/** The address of an atlas standing at a year, with someone open. */
export function atlasHref(region: string, pack: string, link: AtlasLink = {}): string {
  return `/${region}/${pack}${atlasQuery(link)}`
}

/** Just the query, `?year=…&entity=…`, or nothing when there is nothing to say. */
export function atlasQuery({ year, beside, entity, stage, at }: AtlasLink): string {
  const params = new URLSearchParams()
  if (year !== undefined && Number.isInteger(year)) params.set('year', String(year))
  if (beside !== undefined && Number.isInteger(beside)) params.set('beside', String(beside))
  if (entity) params.set('entity', entity)
  if (entity && stage !== undefined) params.set('stage', String(stage))
  if (at && !entity) params.set('at', writePoint(at))
  // A comma is legal in a query, and a point is easier to read with one.
  const query = params.toString().replace('%2C', ',')
  return query ? `?${query}` : ''
}
