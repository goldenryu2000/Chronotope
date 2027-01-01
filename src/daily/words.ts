import type { Game, Nearness, When, Where } from './score'
import { COMPASS, KM_STEPS, RIGHT } from './score'

/** The feedback a guess gets, in words. */

const km = (value: number) => value.toLocaleString('en')

export function whereWords({ near, heading }: Where): string {
  if (near === RIGHT) return 'The place is right.'
  const distance = near === 0
    ? `More than ${km(KM_STEPS[2])} km away`
    : `Within ${km(KM_STEPS[3 - near])} km`
  return `${distance}. Look ${heading}.`
}

const HOW_LONG: Record<Exclude<Nearness, 4>, string> = {
  3: 'less than a century',
  2: 'one to three centuries',
  1: 'three to ten centuries',
  0: 'more than a thousand years',
}

export function whenWords({ near, go }: When): string {
  if (near === RIGHT) return 'The time is right.'
  return `Too ${go === 'earlier' ? 'late' : 'early'}, by ${HOW_LONG[near as Exclude<Nearness, 4>]}.`
}

/** What a guess turned out to be, told once the answer is known. */
export function whereExactly({ km: distance }: Where): string {
  const rounded = distance < 100 ? Math.round(distance) : Math.round(distance / 10) * 10
  return `${km(rounded)} km away`
}

export function whenExactly({ years, go }: When): string {
  if (years === 0) return 'in the right time'
  // `go` is null within the generation's grace, where either word would do.
  const side = go === 'earlier' ? ' too late' : go === 'later' ? ' too early' : ' out'
  return `${km(years)} ${years === 1 ? 'year' : 'years'}${side}`
}

/** A dial filling up. Plain text, so it survives any app it is pasted into. */
export const DIAL = ['○', '◔', '◑', '◕', '●'] as const

export function resultWords(game: Game, guesses: number): string {
  if (game.solved) return `Found in ${game.rounds.length} of ${guesses}`
  if (game.place) return 'Found the place, not the time'
  if (game.year !== null) return 'Found the time, not the place'
  return 'Not found this time'
}

/**
 * A result to paste somewhere, that gives nothing away.
 *
 * How near each guess was, and never which way: a compass point and a century
 * are most of the answer to somebody who has not played yet. The address names
 * the day, so it opens the same puzzle whenever it is followed.
 */
export function shareText(game: Game, number: number, guesses: number, url: string): string {
  const row = (nears: Nearness[]) => nears.map((near) => DIAL[near]).join('')
  return [
    `Chronotope daily no. ${number}`,
    resultWords(game, guesses),
    `Where ${row(game.rounds.map((round) => round.where.near))}`,
    `When ${row(game.rounds.map((round) => round.when.near))}`,
    url,
  ].join('\n')
}

/** "38° north, 24° east", for a pin nobody can see. */
export function coordinateWords({ lng, lat }: { lng: number; lat: number }): string {
  return `${Math.abs(Math.round(lat))}° ${lat < 0 ? COMPASS[4] : COMPASS[0]}, `
    + `${Math.abs(Math.round(lng))}° ${lng < 0 ? COMPASS[6] : COMPASS[2]}`
}

/**
 * "the 5th century BCE", from a signed year.
 *
 * Strictly, 1300 is the last year of the 13th century. Most dates here are
 * round because they are estimates, and "from 1300" means the 14th.
 */
export function centuryWords(year: number): string {
  const number = year < 0 ? Math.ceil(-year / 100) : Math.floor(year / 100) + 1
  const tail = number % 100 >= 11 && number % 100 <= 13
    ? 'th'
    : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[number % 10] ?? 'th'
  return `the ${number}${tail} century ${year < 0 ? 'BCE' : 'CE'}`
}
