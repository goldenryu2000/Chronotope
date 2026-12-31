import { isSlug } from '../data/schemas'

/**
 * Where an atlas address says to stand: `?year=-350&entity=plato`.
 *
 * Only a year and a figure, and a second year when the map is split:
 * `?year=1914&beside=1920` is 1914 on the left and 1920 on the right. The pack and the region are the path, and the
 * camera is left to the plate: a link names a moment and who to open, not a
 * zoom that was only ever right on the screen it was copied from.
 */
export interface AtlasLink {
  year?: number
  /** The year on the right of a split map. `year` is then the left's. */
  beside?: number
  entity?: string
}

/** A plain signed year, as the store keeps it. There is no year 0. */
const YEAR = /^-?\d{1,6}$/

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

  return link
}

const readYear = (text: string | null): number | null =>
  text !== null && YEAR.test(text) && Number(text) !== 0 ? Number(text) : null

/** The address of an atlas standing at a year, with someone open. */
export function atlasHref(region: string, pack: string, link: AtlasLink = {}): string {
  return `/${region}/${pack}${atlasQuery(link)}`
}

/** Just the query, `?year=…&entity=…`, or nothing when there is nothing to say. */
export function atlasQuery({ year, beside, entity }: AtlasLink): string {
  const params = new URLSearchParams()
  if (year !== undefined && Number.isInteger(year)) params.set('year', String(year))
  if (beside !== undefined && Number.isInteger(beside)) params.set('beside', String(beside))
  if (entity) params.set('entity', entity)
  const query = params.toString()
  return query ? `?${query}` : ''
}
