// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { dateOfDay } from './schedule'
import { readDay, readStatuses, saveDay, STORAGE_KEY } from './storage'

const FIGURE = '0123456789'
const guess = { lng: 10, lat: 20, year: -350 }

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('the stored games', () => {
  it('come back as they were left', () => {
    saveDay(3, FIGURE, [guess])
    saveDay(4, FIGURE, [guess, guess], 'found')
    expect(readDay(3, FIGURE)?.guesses).toEqual([guess])
    expect(readStatuses()).toEqual({ [dateOfDay(3)]: 'started', [dateOfDay(4)]: 'found' })
  })

  it('are not shown for a day that has since changed figure', () => {
    saveDay(3, FIGURE, [guess])
    expect(readDay(3, 'abcdefabcd')).toBeNull()
  })

  it('survive anything at all being in storage', () => {
    for (const text of ['', '{', 'null', '[]', '7', '"x"', `{"${dateOfDay(3)}":null}`, `"${'x'.repeat(500_000)}"`]) {
      localStorage.setItem(STORAGE_KEY, text)
      expect(readDay(3, FIGURE)).toBeNull()
      expect(readStatuses()).toEqual({})
    }
  })

  it('drop one bad day and keep the rest', () => {
    const good = { figure: FIGURE, guesses: [guess] }
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      [dateOfDay(1)]: good,
      [dateOfDay(2)]: { ...good, guesses: [{ ...guess, lat: 900 }] },
      [dateOfDay(3)]: { ...good, guesses: Array(6).fill(guess) },
      [dateOfDay(4)]: { ...good, guesses: [{ ...guess, year: 0 }] },
      [dateOfDay(5)]: { ...good, result: 'perfect' },
      'not a date': good,
    }))
    expect(Object.keys(readStatuses())).toEqual([dateOfDay(1)])
  })

  it('do not grow for ever', () => {
    const many = Object.fromEntries(Array.from({ length: 450 }, (_, day) =>
      [dateOfDay(day), { figure: FIGURE, guesses: [guess] }]))
    localStorage.setItem(STORAGE_KEY, JSON.stringify(many))
    saveDay(450, FIGURE, [guess])
    const kept = Object.keys(readStatuses())
    expect(kept).toHaveLength(400)
    expect(kept).toContain(dateOfDay(450))
    expect(kept).not.toContain(dateOfDay(0))
  })

  it('are only missed, not fatal, where storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(() => saveDay(3, FIGURE, [guess])).not.toThrow()
    expect(readDay(3, FIGURE)).toBeNull()
  })
})
