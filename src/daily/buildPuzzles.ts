import { createHash } from 'node:crypto'
import { z } from 'zod'
import { activeAt, midSpan, withActiveSpan, type ActiveEntity } from '../data/entitySpan'
import { SLUG_PATTERN, type Pack, type Region } from '../data/schemas'
import { contains } from '../lib/bbox'
import { distanceKm } from '../lib/geo'
import { LIFETIME } from './score'
import { resolveEras } from '../timeline/resolveEras'
import { buildScale } from '../timeline/scale'
import heldBackFile from '../../data/daily/held-back.json'
import joinedFile from '../../data/daily/joined.json'
import { cluesFor, namesOf, spanWords } from './clues'
import { PuzzleSchema, type Puzzle } from './puzzle'
import { redact } from './redact'
import { parseDate, type PoolEntry } from './schedule'

/**
 * Figures left out by hand, with why. Some pictures are lettered with a name,
 * some show nobody, and some figures belong to an ocean rather than a place.
 * No rule can see any of that, so somebody looked at every picture. The list
 * lives with the content, because it names figures and the engine may not.
 */
export const HELD_BACK = z
  .array(z.object({
    pack: z.string().regex(SLUG_PATTERN),
    slug: z.string().regex(SLUG_PATTERN),
    reason: z.string().min(1),
  }))
  .parse(heldBackFile)

/**
 * Figures added since the calendar began, by the first date they may play.
 *
 * Every date before it keeps the figure it had. So the date given to a new
 * batch has to be later than the day it goes live, with a few days to spare.
 */
export const JOINED = z
  .array(z.object({
    from: z.string().refine((text) => parseDate(text) !== null, 'must be a date since the first puzzle'),
    pack: z.string().regex(SLUG_PATTERN),
    slugs: z.array(z.string().regex(SLUG_PATTERN)).min(1),
  }))
  .parse(joinedFile)

/** The first day a figure could come up: day 0, unless they were added later. */
function joinedOn(pack: string, slug: string): number {
  return parseDate(
    JOINED.find((batch) => batch.pack === pack && batch.slugs.includes(slug))?.from ?? '') ?? 0
}

/** The first day a pack had anybody in the calendar: day 0, unless all of it came later. */
function arrivalOf(pack: string, figures: readonly { id: string }[]): number {
  return figures.length === 0 ? 0 : Math.min(...figures.map(({ id }) => joinedOn(pack, id)))
}

/**
 * Whoever joined by this day may be named beside anybody in a pack as old as
 * theirs, and answers already given name some of them. Anybody later is named
 * only beside figures who joined no earlier. Never change it: it would rewrite
 * those answers.
 */
const COMPANY_SETTLED = parseDate('2027-01-08')!

/** The pool as the calendar needs it, with the day each newcomer joins. */
export function poolOf(puzzles: readonly Puzzle[]): PoolEntry[] {
  const days = new Map(JOINED.flatMap(({ from, pack, slugs }) =>
    slugs.map((slug) => [figureKey(pack, slug), parseDate(from)!] as const)))
  return puzzles.map(({ key, pack, answer }) => {
    const from = days.get(key)
    return { key, pack: pack.slug, lng: answer.lng, lat: answer.lat, ...(from === undefined ? {} : { from }) }
  })
}

/**
 * The widest a span may be, as a share of the timeline the reader is given.
 * Past half of it, any year at all is probably right and "when?" is no
 * longer a question.
 */
export const WIDEST_SPAN = 0.5

/** Others named at the reveal. */
const COMPANY = 4
/** And how far apart, so they are not all from one town. */
const COMPANY_APART_KM = 1000

/** Opaque and stable: it orders the calendar, so changing it reorders every day. */
export function figureKey(pack: string, slug: string): string {
  return createHash('sha256').update(`${pack}/${slug}`).digest('hex').slice(0, 10)
}

/** Who can be asked about: pictured, placeable, and with a time worth guessing. */
export function playable(region: Region, pack: Pack): ActiveEntity[] {
  const scale = buildScale(resolveEras(region, pack))
  const held = new Set(HELD_BACK.filter((entry) => entry.pack === pack.id).map((entry) => entry.slug))
  return pack.entities
    .filter((entity) => entity.image !== undefined
      && !held.has(entity.id)
      && contains(region.bbox, entity.lng, entity.lat)
      && entity.start >= scale.start && entity.end <= scale.end
      && scale.toPosition(entity.end) - scale.toPosition(entity.start) <= WIDEST_SPAN)
    .map((entity) => withActiveSpan(entity, pack.activeOffset))
}

/** The middle of a figure's time, stepping over the year 0 there never was. */
function momentOf(entity: ActiveEntity): number {
  return midSpan(entity) || 1
}

/** Whose territory a point was in, in a year. Asked once per figure, at build. */
export type TerritoryAt = (lng: number, lat: number, year: number) => Promise<string | null>

export async function buildPuzzles(
  region: Region, packs: readonly Pack[], territoryAt: TerritoryAt,
): Promise<Puzzle[]> {
  const everyone = packs.flatMap((pack) => pack.entities
    .filter((entity) => contains(region.bbox, entity.lng, entity.lat))
    .map((entity) => ({ ...withActiveSpan(entity, pack.activeOffset), pack: pack.id })))
  const arrivals = new Map(packs.map((pack) => [pack.id, arrivalOf(pack.id, playable(region, pack))]))

  return Promise.all(packs.flatMap((pack) => playable(region, pack).map(async (entity) => {
    const moment = momentOf(entity)
    const image = entity.image!
    const names = namesOf(entity)

    return PuzzleSchema.parse({
      key: figureKey(pack.id, entity.id),
      region: region.id,
      pack: { slug: pack.id, title: pack.title },
      image: `/images/${pack.id}/${image.file}`,
      creditWhilePlaying: redact(image.credit, names) === image.credit ? image.credit : null,
      span: spanWords(entity, pack.spanLabel),
      clues: cluesFor(entity, pack),
      answer: {
        slug: entity.id,
        name: entity.name,
        start: entity.start,
        end: entity.end,
        fuzzy: entity.fuzzy ?? false,
        spanLabel: pack.spanLabel,
        lng: entity.lng,
        lat: entity.lat,
        place: entity.place,
        blurb: entity.blurb,
        ideas: entity.ideas,
        credit: { credit: image.credit, licence: image.licence, source: image.source },
        moment,
        territory: await territoryAt(entity.lng, entity.lat, moment),
        company: companyOf(
          everyone.filter((other) => arrivals.get(other.pack)! <= arrivals.get(pack.id)!
            && joinedOn(other.pack, other.id) <= Math.max(COMPANY_SETTLED, joinedOn(pack.id, entity.id))),
          { ...entity, pack: pack.id }, moment,
        ),
      },
    } satisfies Puzzle)
  })))
}

type Neighbour = ActiveEntity & { pack: string }

/**
 * Who else was on the map that year.
 *
 * Lifetimes first: somebody who lived sixty years says "this moment" in a way
 * a dragon attested for five thousand does not. The rest in an order of this
 * figure's own, or the same three gods would keep every classical figure
 * company. Spread out, because the surprise is always who was alive somewhere
 * else.
 *
 * `everyone` is without the packs and figures that arrived after the subject, so
 * that new ones leave the answers already given as they were.
 */
function companyOf(
  everyone: readonly Neighbour[], subject: Neighbour, year: number,
): Puzzle['answer']['company'] {
  const picked: Neighbour[] = []
  const near = (activeAt(everyone, year) as Neighbour[])
    .filter((other) => other.id !== subject.id || other.pack !== subject.pack)
    .map((other) => ({
      other,
      lifetime: other.end - other.start <= LIFETIME,
      order: figureKey(`${subject.pack}/${subject.id}`, `${other.pack}/${other.id}`),
    }))
    .sort((a, b) => Number(b.lifetime) - Number(a.lifetime) || (a.order < b.order ? -1 : 1))
  for (const { other } of near) {
    if (picked.length === COMPANY) break
    if ([subject, ...picked].every((one) => distanceKm(one, other) >= COMPANY_APART_KM)) picked.push(other)
  }
  return picked.map(({ pack, id, name, place }) => ({ pack, slug: id, name, place }))
}
