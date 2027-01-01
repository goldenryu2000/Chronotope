import { describe, expect, it } from 'vitest'
import { GUESSES, judgeWhen, judgeWhere, playThrough, type Target } from './score'
import { centuryWords, coordinateWords, resultWords, shareText, whenExactly, whenWords, whereExactly, whereWords } from './words'

const ATHENS = { lng: 23.7, lat: 38 }
const philosopher: Target = { ...ATHENS, start: -470, end: -399 }
const god: Target = { ...ATHENS, start: -1400, end: 400 }
const at = (lng: number, lat: number, year = -430) => ({ lng, lat, year })

describe('judgeWhere', () => {
  it('is right within reach, and a cult reaches further than a life', () => {
    const rome = at(12.5, 41.9)
    expect(judgeWhere(at(23, 38), philosopher)).toMatchObject({ near: 4, heading: null })
    expect(judgeWhere(at(17, 39), philosopher).near).toBe(3)
    expect(judgeWhere(at(17, 39), god).near).toBe(4)
    expect(judgeWhere(rome, god).near).toBe(3)
  })

  it('steps down with distance', () => {
    expect(judgeWhere(at(0, 51), philosopher).near).toBe(2)
    expect(judgeWhere(at(77, 28), philosopher).near).toBe(1)
    expect(judgeWhere(at(-99, 19), philosopher).near).toBe(0)
  })

  it('points across the map in front of the reader, not over the pole', () => {
    // The great circle from California to Japan leaves to the north-west.
    expect(judgeWhere(at(-120, 36), { lng: 139, lat: 36, start: 1, end: 2 }).heading).toBe('east')
    expect(judgeWhere(at(23.7, 60), philosopher).heading).toBe('south')
    expect(judgeWhere(at(60, 5), philosopher).heading).toBe('north-west')
  })
})

describe('judgeWhen', () => {
  it('takes any year of the span', () => {
    for (const year of [-1400, -1, 1, 400]) {
      expect(judgeWhen(at(0, 0, year), god)).toMatchObject({ near: 4, years: 0, go: null })
    }
  })

  it('allows a generation either side, and no more', () => {
    expect(judgeWhen(at(0, 0, -495), philosopher).near).toBe(4)
    expect(judgeWhen(at(0, 0, -496), philosopher)).toMatchObject({ near: 3, go: 'later' })
    expect(judgeWhen(at(0, 0, -300), philosopher)).toMatchObject({ near: 3, go: 'earlier', years: 99 })
  })

  it('does not count the year 0 there never was', () => {
    expect(judgeWhen(at(0, 0, 1), { ...ATHENS, start: -90, end: -1 }).years).toBe(1)
  })
})

describe('playThrough', () => {
  it('keeps the half that is found', () => {
    const game = playThrough([at(23, 38, 1500), at(140, 36, -430)], philosopher)
    // The second pin was moved to Japan, but the place was already settled.
    expect(game).toMatchObject({ solved: true, over: true, place: { lng: 23, lat: 38 }, year: -430 })
  })

  it('ends after the last guess, and ignores any stored beyond it', () => {
    const wrong = Array.from({ length: GUESSES + 3 }, () => at(-99, 19, 1500))
    expect(playThrough(wrong.slice(0, GUESSES - 1), philosopher).over).toBe(false)
    const game = playThrough(wrong, philosopher)
    expect(game).toMatchObject({ solved: false, over: true })
    expect(game.rounds).toHaveLength(GUESSES)
  })
})

describe('the words', () => {
  it('say how far and which way', () => {
    expect(whereWords(judgeWhere(at(0, 51), philosopher))).toBe('Within 3,000 km. Look south-east.')
    expect(whereWords(judgeWhere(at(-99, 19), philosopher))).toBe('More than 6,000 km away. Look east.')
    expect(whereWords(judgeWhere(at(23, 38), philosopher))).toBe('The place is right.')
    expect(whenWords(judgeWhen(at(0, 0, 1500), philosopher))).toBe('Too late, by more than a thousand years.')
    expect(whenWords(judgeWhen(at(0, 0, -700), philosopher))).toBe('Too early, by one to three centuries.')
  })

  it('give the exact figures once it is over', () => {
    expect(whereExactly(judgeWhere(at(-99, 19), philosopher))).toMatch(/^1\d,\d{3} km away$/)
    expect(whenExactly(judgeWhen(at(0, 0, 1500), philosopher))).toBe('1,898 years too late')
    expect(whenExactly(judgeWhen(at(0, 0, -430), philosopher))).toBe('in the right time')
    expect(whenExactly(judgeWhen(at(0, 0, -480), philosopher))).toBe('10 years out')
  })

  it('name centuries the way round dates mean them', () => {
    expect(centuryWords(-470)).toBe('the 5th century BCE')
    expect(centuryWords(-3000)).toBe('the 30th century BCE')
    expect(centuryWords(1300)).toBe('the 14th century CE')
    expect(centuryWords(1100)).toBe('the 12th century CE')
    expect(centuryWords(50)).toBe('the 1st century CE')
  })

  it('say where a pin is', () => {
    expect(coordinateWords({ lng: -72.2, lat: -13.6 })).toBe('14° south, 72° west')
  })

  it('share a result that gives nothing away', () => {
    const game = playThrough([at(-99, 19, 1500), at(23, 38, -700), at(23, 38, -430)], philosopher)
    const text = shareText(game, 12, GUESSES, 'https://example.org/daily?day=2027-01-11')
    expect(text.split('\n')).toEqual([
      'Chronotope daily no. 12',
      'Found in 3 of 5',
      'Where ○●●',
      'When ○◑●',
      'https://example.org/daily?day=2027-01-11',
    ])
    expect(resultWords(playThrough([at(-99, 19, 1500)], philosopher), GUESSES)).toBe('Not found this time')
  })
})
