import { distanceKm } from '../lib/geo'

/**
 * Which figure belongs to which day.
 *
 * Pages are built once and served as files, and the date is not known then, so
 * the reader's browser works this out. It is a pure function of the day and
 * the pool: everyone with the same build and the same UTC date gets the same
 * figure, with no server involved.
 */

/** The first day there was a puzzle, and so number 1. Never change it. */
export const FIRST_DAY = '2026-12-31'

const DAY_MS = 86_400_000
const FIRST_MS = Date.parse(`${FIRST_DAY}T00:00:00Z`)

/**
 * As far ahead as the schedule is ever worked out. The schedule is walked from
 * day 0, so a clock set to the year 9999 would otherwise hang the page.
 */
const LAST_DAY = 20 * 366

/** How long a figure rests before it can come round in the next pass. */
const REST_DAYS = 30

/** Adjacent days stand at least this far apart where the pool allows it. */
const APART_KM = 2500

/** What the schedule needs to know about a figure, and all the page ships of it. */
export interface PoolEntry {
  /** Opaque, so an address or a stored game does not name anyone. */
  key: string
  pack: string
  lng: number
  lat: number
}

/** Days since the first puzzle at an instant, in UTC. Negative before it. */
export function dayAt(ms: number): number {
  return Math.floor((ms - FIRST_MS) / DAY_MS)
}

/** `2027-01-05`, the name a day goes by in an address and in storage. */
export function dateOfDay(day: number): string {
  return new Date(FIRST_MS + day * DAY_MS).toISOString().slice(0, 10)
}

/** The inverse, or null for anything that is not a real date written that way. */
export function parseDate(text: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
  const ms = Date.parse(`${text}T00:00:00Z`)
  if (Number.isNaN(ms)) return null
  const day = dayAt(ms)
  // `2027-02-30` parses in some engines as 2 March. Only an exact round trip counts.
  return dateOfDay(day) === text ? day : null
}

/**
 * Today's number, given a clock that may be wrong.
 *
 * The page cannot be older than its own build, so a clock that says otherwise
 * is slow and the build's day is the better answer. A fast clock cannot be
 * told apart from a page nobody has redeployed lately; that reader is early to
 * a puzzle, which harms nobody.
 */
export function todayFrom(nowMs: number, builtDay: number): number {
  return Math.min(LAST_DAY, Math.max(0, builtDay, dayAt(nowMs)))
}

/**
 * The day an address asks for, or null to play today's.
 *
 * Tomorrow is refused with the malformed: a puzzle the date has not reached
 * is not a past one.
 */
export function requestedDay(text: string | null, today: number): number | null {
  if (text === null) return null
  const day = parseDate(text)
  return day !== null && day >= 0 && day <= today ? day : null
}

/** A 32-bit seed from a key (FNV-1a). */
function seedOf(key: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < key.length; i++) {
    hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193)
  }
  return hash >>> 0
}

/** One figure's draw for one day. The lowest draw plays. */
function draw(seed: number, day: number): number {
  let hash = seed ^ Math.imul(day + 1, 0x9e3779b1)
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35)
  return (hash ^ (hash >>> 16)) >>> 0
}

/**
 * The order packs take turns in, repeated for ever.
 *
 * Each pack gets turns in proportion to its size, rounded to quarters. Coarse
 * on purpose: exact shares would shift whenever a figure was added, and every
 * later day would shift with them.
 */
function packRhythm(pool: readonly PoolEntry[]): string[] {
  const counts = new Map<string, number>()
  for (const { pack } of pool) counts.set(pack, (counts.get(pack) ?? 0) + 1)
  const turns = [...counts].sort(([a], [b]) => (a < b ? -1 : 1)).map(([pack, count]) => {
    const share = Math.max(1, Math.round((4 * count) / pool.length))
    return { pack, share, left: share }
  })

  // Whoever has most turns left goes next, unless they have just been, so a
  // pack that holds half the pool plays every other day.
  const rhythm: string[] = []
  while (turns.some((turn) => turn.left > 0)) {
    const waiting = turns.filter((turn) => turn.left > 0)
    const rested = waiting.filter((turn) => turn.pack !== rhythm.at(-1))
    const next = (rested.length > 0 ? rested : waiting).reduce((best, turn) =>
      (turn.left - best.left || turn.share - best.share) > 0 ? turn : best)
    next.left--
    rhythm.push(next.pack)
  }
  return rhythm
}

/**
 * The figures for every day from the first through `lastDay`.
 *
 * Walked a day at a time. Each day belongs to a pack by the rhythm above, and
 * among that pack's figures not yet played this pass, standing well away from
 * yesterday's, the one with the lowest draw plays. Nobody repeats until
 * everybody has played.
 *
 * **What adding a figure does.** Draws depend only on the figure and the day,
 * so a newcomer takes the few days it wins outright and the figures it
 * displaces settle elsewhere; the rest of the calendar stays put. Shuffling
 * the pool once and reading down it would have been simpler and would have
 * reshuffled every day, past and future, at every import. This is not a
 * guarantee: a handful of past days do change, and `schedule.test.ts` bounds
 * how many. Freezing them exactly would need a committed calendar that every
 * import has to remember to extend, which is not worth it for a puzzle. A
 * stored game names its figure, so one that no longer matches its day is
 * simply not shown.
 */
export function scheduleThrough(pool: readonly PoolEntry[], lastDay: number): PoolEntry[] {
  if (pool.length === 0) return []

  const rhythm = packRhythm(pool)
  const figures = pool.map((entry) => ({ entry, seed: seedOf(entry.key), plays: 0, last: -Infinity }))
  type Figure = (typeof figures)[number]
  const days: PoolEntry[] = []
  let pass = 0
  let left = figures.length
  let previous: PoolEntry | null = null

  /** Narrows only if someone is left, so a rule bends before a day goes empty. */
  const prefer = (from: Figure[], test: (figure: Figure) => boolean): Figure[] => {
    const kept = from.filter(test)
    return kept.length > 0 ? kept : from
  }

  for (let day = 0; day <= Math.min(lastDay, LAST_DAY); day++) {
    if (left === 0) {
      pass++
      left = figures.length
    }

    const yesterday: PoolEntry | null = previous
    let open = figures.filter((figure) => figure.plays === pass)
    open = prefer(open, (figure) => day - figure.last > REST_DAYS)
    open = prefer(open, (figure) => figure.entry.pack !== yesterday?.pack)
    const turn = rhythm[day % rhythm.length]
    if (open.some((figure) => figure.entry.pack === turn)) {
      open = open.filter((figure) => figure.entry.pack === turn)
    } else {
      // That pack has run out or played yesterday. The fullest one covers for it.
      const remaining = (pack: string) => open.filter((figure) => figure.entry.pack === pack).length
      const packs = [...new Set(open.map((figure) => figure.entry.pack))].sort()
      const cover = packs.reduce((best, pack) => (remaining(pack) > remaining(best) ? pack : best))
      open = open.filter((figure) => figure.entry.pack === cover)
    }
    open = prefer(open, (figure) => !yesterday || distanceKm(figure.entry, yesterday) >= APART_KM)

    const chosen = open.reduce((best, figure) =>
      (draw(figure.seed, day) < draw(best.seed, day) ? figure : best))
    chosen.plays++
    chosen.last = day
    left--
    previous = chosen.entry
    days.push(chosen.entry)
  }

  return days
}
