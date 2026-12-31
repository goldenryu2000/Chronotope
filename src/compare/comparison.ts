import { mappedYear, type BorderYears } from '../map/borderFilter'

/** Which half of a split map. */
export type Side = 'left' | 'right'

/**
 * Two years on one map.
 *
 * The timeline still moves exactly one year, the one the rest of the atlas has
 * always called *the* year: it belongs to the `active` half. The other half's
 * year is `held`. Turning to the other half swaps the two, so the timeline, the
 * panel and the layer menu never have to learn that there is a second map.
 */
export interface Comparison {
  /**
   * The half the reader's own map is on.
   *
   * It is the map that was there before the split and the one left after it,
   * so its year is the year the reader is returned to.
   */
  home: Side
  active: Side
  held: number
}

export const otherSide = (side: Side): Side => (side === 'left' ? 'right' : 'left')

/** The year a half shows, given the year the timeline stands at. */
export function yearOn(side: Side, comparison: Comparison, year: number): number {
  return side === comparison.active ? year : comparison.held
}

/** The same two years, with the timeline now moving `side`. */
export function turnTo(
  side: Side, comparison: Comparison, year: number,
): { comparison: Comparison; year: number } {
  if (side === comparison.active) return { comparison, year }
  return { comparison: { ...comparison, active: side, held: year }, year: comparison.held }
}

/**
 * Whether two years draw the same borders.
 *
 * The corpus is a run of snapshots, so 1915 and 1918 are one picture. A split
 * down the middle of one picture looks like a broken feature, and implies that
 * nothing changed when the truth is that nothing was recorded.
 */
export function sameBorders(
  a: number, b: number, changes: readonly number[], years: BorderYears | undefined,
): boolean {
  const low = mappedYear(Math.min(a, b), years)
  const high = mappedYear(Math.max(a, b), years)
  return !changes.some((change) => change > low && change <= high)
}

/**
 * The nearest year to move the active half to so that the borders differ.
 *
 * Away from the held year, so the two halves keep the order they are in: the
 * later half goes on to the next change, the earlier one back to the snapshot
 * before. Null when the corpus holds a single picture.
 */
export function nearestDifference(
  active: number,
  held: number,
  changes: readonly number[],
  range: { start: number; end: number },
): number | null {
  const low = Math.min(active, held)
  const high = Math.max(active, held)
  const later = changes.find((change) => change > high && change <= range.end) ?? null
  const earlier = snapshotBefore(low, changes, range)
  return active >= held ? later ?? earlier : earlier ?? later
}

/** The first year of the snapshot before the one `year` falls in. */
export function snapshotBefore(
  year: number, changes: readonly number[], range: { start: number; end: number },
): number | null {
  const current = changes.findLastIndex((change) => change <= year)
  if (current < 0) return null
  // Before the first change there is still one picture, from the start.
  const start = Math.max(range.start, changes[current - 1] ?? range.start)
  return start < changes[current] ? start : null
}
