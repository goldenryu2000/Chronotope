import type { Entity } from './schemas'

/**
 * The span arithmetic that decides which pins are on the map at a given year.
 *
 * Carried over from the ported build's `src/data/entities.ts`, minus its
 * loader: fetching is now `Atlas`'s job (one artifact, one request), but the
 * offset and fade rules below are content semantics and survive the move
 * intact.
 */

/** Years over which a pin fades in and out at the edges of its span. */
export const FADE_YEARS = 15

/** The years the map shows something, which is all the arithmetic below reads. */
export interface ActiveSpan {
  /** First year the map shows them, after the pack's activeOffset. */
  from: number
  /** Last year the map shows them. */
  to: number
}

export interface ActiveEntity extends Entity, ActiveSpan {}

/**
 * Applies the pack's offset to an entity's raw span.
 *
 * Philosophy offsets by roughly adulthood: showing a thinker from the year of
 * birth would put a newborn Aristotle in Macedon for two decades before he had
 * an idea. Packs whose spans already mean "attested" set the offset to 0,
 * because there is no equivalent of growing up.
 */
export function withActiveSpan<T extends { start: number; end: number }>(
  entity: T, offset: number,
): T & ActiveSpan {
  const length = entity.end - entity.start
  const from = length > offset ? entity.start + offset : entity.start
  return { ...entity, from, to: entity.end }
}

export function isActive(entity: ActiveSpan, year: number): boolean {
  return year >= entity.from && year <= entity.to
}

/**
 * How strongly to draw a pin at a given year: full through the middle of a
 * span, tapering at both ends so scrubbing feels continuous rather than like
 * things snapping in and out of existence.
 */
export function presence(entity: ActiveSpan, year: number): number {
  const edge = Math.min(year - entity.from, entity.to - year)
  if (edge < 0) return 0
  return Math.min(1, edge / FADE_YEARS)
}

export function activeAt(entities: readonly ActiveEntity[], year: number): ActiveEntity[] {
  return entities.filter((entity) => isActive(entity, year))
}

/** How many years away from being on the map an entity is at a given year. */
function gapFrom(entity: ActiveEntity, year: number): number {
  if (year < entity.from) return entity.from - year
  if (year > entity.to) return year - entity.to
  return 0
}

/**
 * The entity nearest in time to an empty year.
 *
 * A sparse pack leaves stretches with nothing on the map. Rather than showing
 * a silent world and letting the user wonder whether it is broken, the empty
 * state can point at the closest thing there is.
 */
export function nearestInTime(
  entities: readonly ActiveEntity[],
  year: number,
): ActiveEntity | null {
  let best: ActiveEntity | null = null
  let bestGap = Infinity

  for (const entity of entities) {
    const gap = gapFrom(entity, year)
    if (gap < bestGap) {
      best = entity
      bestGap = gap
    }
  }

  return best
}

/** A year at which the entity is comfortably on the map, not at a fade edge. */
export function midSpan(entity: ActiveSpan): number {
  return Math.round((entity.from + entity.to) / 2)
}

/**
 * The year an atlas should open on, given the year it was asked to.
 *
 * A pack names one opening year for everywhere it is laid, and that year is
 * chosen for the whole of what the pack holds. Read through a plate that draws
 * only part of it, the same year can be empty: philosophy opens in 350 BCE,
 * which is Plato's Athens and nobody at all in India, where the nearest
 * figures are a century dead and four centuries unborn.
 *
 * So the asked-for year is kept whenever anyone is there, and otherwise the
 * atlas opens where its own empty state would have offered to send the reader
 * — the nearest figure in time, at a year they are comfortably on the map.
 * The two agreeing is the point: an atlas that opens empty has spent its first
 * impression asking to be rescued.
 *
 * Identity when the plate has nobody at all: there is no year that helps, and
 * inventing one would move the timeline for no reason.
 */
export function openingYear(entities: readonly ActiveEntity[], wanted: number): number {
  if (entities.length === 0) return wanted
  if (activeAt(entities, wanted).length > 0) return wanted
  const nearest = nearestInTime(entities, wanted)
  return nearest ? midSpan(nearest) : wanted
}
