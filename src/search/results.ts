import { distanceKm } from '../lib/geo'
import { formatYear, parseYear } from '../lib/year'
import type { SearchIndex } from '../data/schemas'
import type { RegionLayer } from '../read/regionLayers'
import { literalScore, MAX_QUERY, prepare, prepareQuery, typoScore, type Folded } from './match'
import { comfortable, shownYears, type IndexFigure, type IndexPack } from './travel'

/** Somebody to travel to. */
export interface FigureTarget {
  kind: 'figure'
  pack: IndexPack
  figure: IndexFigure
}

/** What choosing a result does. */
export type Target =
  | FigureTarget
  /** A place or a tradition: opens as a list of the figures in it. */
  | { kind: 'group'; members: readonly FigureTarget[] }
  | { kind: 'layer'; layer: RegionLayer; extent: SearchIndex['layers'][number]['extent'] }
  | { kind: 'tour'; slug: string }
  | { kind: 'year'; year: number }

export interface Result {
  key: string
  title: string
  /** What it is, in a word. */
  label: string
  /** When and where. */
  detail: string
  target: Target
}

/** A result with the words it can be found by. */
interface Entry extends Result {
  name: Folded
  /** Another name for the same thing, as good as the first. */
  aka?: Folded
  /** Words about it rather than names for it: found, but after every name. */
  about: readonly Folded[]
  rank: number
}

export type Catalogue = readonly Entry[]

/** Enough to choose from without becoming a list to read. */
export const RESULT_LIMIT = 12
export const SUGGESTION_LIMIT = 5

/** Two places with one name are one place only if they are this close. */
const SAME_PLACE_KM = 2000

/** As the figure's panel writes it, with spaces a narrow column will not break at. */
function years(start: number, end: number, fuzzy = false): string {
  return `${fuzzy ? 'c. ' : ''}${formatYear(start)} – ${formatYear(end)}`.replaceAll(' ', '\u00a0')
}

export function figureResult({ pack, figure }: FigureTarget): Result {
  return {
    key: `figure:${pack.slug}:${figure.slug}`,
    title: figure.name,
    label: 'Figure',
    detail: [
      figure.aka, pack.title, figure.place, years(figure.start, figure.end, figure.fuzzy),
    ].filter(Boolean).join(' · '),
    target: { kind: 'figure', pack, figure },
  }
}

/**
 * A place or a tradition, as a result.
 *
 * With one figure in it, choosing it goes straight to them: a list of one is a
 * question the reader has already answered.
 */
function groupResult(
  base: { key: string; title: string; label: string; context?: string },
  members: readonly FigureTarget[],
): Result {
  const sorted = [...members].sort((a, b) => a.figure.start - b.figure.start)
  const who = sorted.length === 1 ? sorted[0].figure.name : `${sorted.length} figures`
  return {
    key: base.key,
    title: base.title,
    label: base.label,
    detail: [base.context, who].filter(Boolean).join(' · '),
    target: sorted.length === 1 ? sorted[0] : { kind: 'group', members: sorted },
  }
}

interface Place {
  title: string
  contexts: Set<string>
  members: FigureTarget[]
}

/**
 * The places the figures stand in.
 *
 * The content names a place as its city and whose it then was: `Alexandria,
 * Roman Egypt`, `Alexandria, Eastern Roman Empire`. The city is the place, and
 * gathering on it is what puts Philo and Hypatia in one list across four
 * centuries. The rest is kept to search by.
 */
export function placesOf(figures: readonly FigureTarget[]): Place[] {
  const byName = new Map<string, Place[]>()
  for (const target of figures) {
    const comma = target.figure.place.indexOf(',')
    const title = comma < 0 ? target.figure.place : target.figure.place.slice(0, comma)
    const key = prepare(title).text
    const namesakes = byName.get(key) ?? []
    byName.set(key, namesakes)

    let place = namesakes.find((one) => distanceKm(one.members[0].figure, target.figure) <= SAME_PLACE_KM)
    if (!place) {
      place = { title, contexts: new Set(), members: [] }
      namesakes.push(place)
    }
    if (comma >= 0) place.contexts.add(target.figure.place.slice(comma + 1).trim())
    place.members.push(target)
  }
  return [...byName.values()].flat()
}

/**
 * Everything that can be found, folded once so a keystroke only compares.
 *
 * `offered` and `layers` are what the page itself can open. The index is a
 * separate document and may be from a newer or older build than the page, and
 * a view naming a pack the page does not have would wait for it forever.
 */
export function buildCatalogue(
  index: SearchIndex,
  offered: ReadonlySet<string>,
  layers: readonly RegionLayer[],
): Catalogue {
  const packs = index.packs.filter((pack) => offered.has(pack.slug))
  const figures = figuresOf(packs)

  const entry = (
    rank: number, result: Result, about: readonly string[] = [], aka?: string,
  ): Entry => ({
    ...result, rank, name: prepare(result.title), about: about.map(prepare),
    ...(aka ? { aka: prepare(aka) } : {}),
  })

  return [
    ...figures.map((target) => entry(0, figureResult(target), [], target.figure.aka)),

    ...placesOf(figures).map((place) =>
      entry(1, groupResult({
        key: `place:${place.title}:${place.members[0].figure.slug}`, title: place.title, label: 'Place',
      }, place.members), [...place.contexts])),

    ...packs.flatMap((pack) =>
      pack.traditions.flatMap((tradition, position) => {
        const members = figures.filter(
          (target) => target.pack === pack && target.figure.traditions.includes(position),
        )
        if (members.length === 0) return []
        return [entry(2, groupResult({
          key: `tradition:${pack.slug}:${tradition.slug}`,
          title: tradition.label,
          label: 'Tradition',
          context: `${pack.title} · ${tradition.area}`,
        }, members), [tradition.area])]
      })),

    ...index.tours.map((tour) =>
      entry(3, {
        key: `tour:${tour.slug}`,
        title: tour.title,
        label: 'Tour',
        detail: `${tour.subtitle} · ${tour.stops} stops`,
        target: { kind: 'tour', slug: tour.slug },
      }, [tour.subtitle])),

    ...layers.flatMap((layer) => {
      const extent = index.layers.find((one) => one.slug === layer.slug)?.extent
      if (!extent) return []
      return [entry(4, {
        key: `layer:${layer.slug}`,
        title: layer.name,
        label: 'Layer',
        detail: years(layer.valid.start, layer.valid.end),
        target: { kind: 'layer', layer, extent },
      })]
    }),
  ]
}

function figuresOf(packs: readonly IndexPack[]): FigureTarget[] {
  return packs.flatMap((pack) =>
    pack.figures.map((figure): FigureTarget => ({ kind: 'figure', pack, figure })))
}

function best(entry: Entry, query: Folded, score: (query: Folded, name: Folded) => number): number {
  return Math.max(
    score(query, entry.name),
    // A hair behind, so of two equal matches the name on the map comes first.
    entry.aka ? score(query, entry.aka) - 1 : 0,
    // Under half, so being about a word never beats being called it.
    ...entry.about.map((words) => score(query, words) * 0.45),
  )
}

/**
 * What a query finds, best first.
 *
 * Misspellings are forgiven only when nothing matches as typed. Mixing the two
 * would put Pluto under every search for Plato, spelled correctly.
 */
export function findByName(catalogue: Catalogue, input: string): Result[] {
  const query = prepareQuery(input)
  if (!query.text) return []

  for (const score of [literalScore, typoScore]) {
    const found = catalogue
      .map((entry) => ({ entry, score: best(entry, query, score) }))
      .filter((hit) => hit.score > 0)
      .sort((a, b) =>
        b.score - a.score ||
        a.entry.rank - b.entry.rank ||
        a.entry.name.text.length - b.entry.name.text.length ||
        (a.entry.name.text < b.entry.name.text ? -1 : 1))
    if (found.length > 0) return found.map((hit) => hit.entry)
  }
  return []
}

/** A typed year as somewhere to go, when the timeline reaches it. */
export function findYear(
  input: string, reach: { start: number; end: number },
): { result?: Result; outside?: boolean } {
  const year = parseYear(input.slice(0, MAX_QUERY))
  if (year === null) return {}
  if (year < reach.start || year > reach.end) return { outside: true }
  return {
    result: {
      key: 'year',
      title: formatYear(year),
      label: 'Year',
      detail: 'Move the timeline here',
      target: { kind: 'year', year },
    },
  }
}

/**
 * A few people to start from, before anything is typed: some who are on the
 * map in the year already on screen.
 *
 * One pack at a time in turn, the one showing last, because its figures are
 * already in front of the reader and the others' are what the map cannot tell
 * them about this year. Within a pack, whoever was there most briefly: a god
 * attested for three thousand years says nothing about this one in particular.
 */
export function suggestions(
  index: SearchIndex, offered: ReadonlySet<string>, showing: string, year: number,
): Result[] {
  const queues = index.packs
    .filter((pack) => offered.has(pack.slug))
    .sort((a, b) => Number(a.slug === showing) - Number(b.slug === showing))
    .map((pack) =>
      figuresOf([pack])
        .filter(({ figure }) => comfortable(shownYears(pack, figure), year))
        .sort((a, b) =>
          (a.figure.end - a.figure.start) - (b.figure.end - b.figure.start) ||
          (a.figure.slug < b.figure.slug ? -1 : 1)))

  const picked: Result[] = []
  for (let turn = 0; picked.length < SUGGESTION_LIMIT; turn += 1) {
    const round = queues.flatMap((queue) => queue[turn] ?? [])
    if (round.length === 0) break
    picked.push(...round.map(figureResult))
  }
  return picked.slice(0, SUGGESTION_LIMIT)
}
