import { distanceKm } from '../lib/geo'
import { yearsBetween } from '../lib/year'

/** How many guesses a day allows. One per clue, so the last guess has them all. */
export const GUESSES = 5

export interface Guess {
  lng: number
  lat: number
  year: number
}

/** What a guess is measured against. */
export interface Target {
  lng: number
  lat: number
  /** Inclusive, as every artifact writes a span. */
  start: number
  end: number
}

/**
 * How near, in five steps. 4 is right and 0 is far off.
 *
 * Steps rather than figures. "4,312 km, bearing 71" is an instruction, and the
 * second guess would only be arithmetic; "within 6,000 km, to the east" still
 * leaves the reader to think about who lived out there.
 */
export type Nearness = 0 | 1 | 2 | 3 | 4

export const RIGHT = 4

export const COMPASS = [
  'north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west',
] as const
export type Heading = (typeof COMPASS)[number]

export interface Where {
  near: Nearness
  km: number
  /** Which way to go across the map. Null once the place is right. */
  heading: Heading | null
  /** The same in degrees clockwise from north, for the arrow on the mark. */
  degrees: number
}

export interface When {
  near: Nearness
  /** Years outside the span, 0 inside it. */
  years: number
  /** Which way to go. Null once the time is right. */
  go: 'earlier' | 'later' | null
}

/** A life is one town; a cult is a country, and its pin only stands for it. */
export const LIFETIME = 120
const TOWN_KM = 500
const COUNTRY_KM = 800

/** Outer edge of steps 3, 2 and 1. */
export const KM_STEPS = [1500, 3000, 6000] as const
export const YEAR_STEPS = [100, 300, 1000] as const

/** A generation either side. Many of these dates are not known better than that. */
const GRACE_YEARS = 25

function step(value: number, right: number, edges: readonly [number, number, number]): Nearness {
  if (value <= right) return 4
  if (value <= edges[0]) return 3
  if (value <= edges[1]) return 2
  if (value <= edges[2]) return 1
  return 0
}

/** How far from the pin still counts as the right place. */
export function reachKm(target: Target): number {
  return target.end - target.start <= LIFETIME ? TOWN_KM : COUNTRY_KM
}

/** Web Mercator's y, up the page, in degrees at the equator. */
function mercator(lat: number): number {
  const clamped = Math.min(85, Math.max(-85, lat))
  return (Math.log(Math.tan(Math.PI / 4 + (clamped * Math.PI) / 360)) * 180) / Math.PI
}

/**
 * The direction as the map draws it, not as a ship would steer.
 *
 * The great-circle course from California to Japan sets off north-west, over
 * the edge of a map that has edges. The arrow has to point at the place the
 * reader can see.
 */
function bearing(from: Guess, to: Target): number {
  const degrees = (Math.atan2(to.lng - from.lng, mercator(to.lat) - mercator(from.lat)) * 180) / Math.PI
  return (degrees + 360) % 360
}

export function judgeWhere(guess: Guess, target: Target): Where {
  const km = distanceKm(guess, target)
  const near = step(km, reachKm(target), KM_STEPS)
  const degrees = bearing(guess, target)
  return {
    near,
    km,
    heading: near === RIGHT ? null : COMPASS[Math.round(degrees / 45) % 8],
    degrees,
  }
}

/** Any year of the span is right: nobody was "attested" on one day in it. */
export function judgeWhen(guess: Guess, target: Target): When {
  const early = guess.year < target.start
  const late = guess.year > target.end
  const years = early
    ? yearsBetween(guess.year, target.start)
    : late ? yearsBetween(target.end, guess.year) : 0
  const near = step(years, GRACE_YEARS, YEAR_STEPS)
  return { near, years, go: near === RIGHT ? null : early ? 'later' : 'earlier' }
}

export interface Judged {
  guess: Guess
  where: Where
  when: When
}

export interface Game {
  rounds: Judged[]
  /**
   * The half already found, which later guesses keep. Place and time are two
   * questions, and answering one should not have to be done twice. It is also
   * where the map helps most: with the year found, the borders on screen are
   * the ones the figure knew.
   */
  place: { lng: number; lat: number } | null
  year: number | null
  solved: boolean
  over: boolean
}

export function playThrough(guesses: readonly Guess[], target: Target): Game {
  const game: Game = { rounds: [], place: null, year: null, solved: false, over: false }
  for (const raw of guesses) {
    if (game.over) break
    const guess: Guess = {
      lng: game.place?.lng ?? raw.lng,
      lat: game.place?.lat ?? raw.lat,
      year: game.year ?? raw.year,
    }
    const where = judgeWhere(guess, target)
    const when = judgeWhen(guess, target)
    game.rounds.push({ guess, where, when })
    if (where.near === RIGHT) game.place = { lng: guess.lng, lat: guess.lat }
    if (when.near === RIGHT) game.year = guess.year
    game.solved = game.place !== null && game.year !== null
    game.over = game.solved || game.rounds.length >= GUESSES
  }
  return game
}
