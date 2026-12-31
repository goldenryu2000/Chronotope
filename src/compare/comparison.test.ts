import { describe, expect, it } from 'vitest'
import {
  nearestDifference, sameBorders, snapshotBefore, turnTo, yearOn, type Comparison,
} from './comparison'

const CHANGES = [1500, 1880, 1900, 1914, 1920, 1930]
const RANGE = { start: 1000, end: 2026 }
const YEARS = { first: 1200, last: 1935 }
const split: Comparison = { home: 'left', active: 'right', held: 1914 }

describe('turning to the other half', () => {
  it('swaps which year the timeline moves and leaves both halves as they were', () => {
    const turned = turnTo('left', split, 1920)
    expect(turned).toEqual({ comparison: { home: 'left', active: 'left', held: 1920 }, year: 1914 })
    expect(yearOn('left', turned.comparison, turned.year)).toBe(yearOn('left', split, 1920))
    expect(yearOn('right', turned.comparison, turned.year)).toBe(yearOn('right', split, 1920))
  })

  it('does nothing to the half already in use', () => {
    expect(turnTo('right', split, 1920)).toEqual({ comparison: split, year: 1920 })
  })
})

describe('sameBorders', () => {
  it('knows two years of one snapshot, in either order', () => {
    expect(sameBorders(1915, 1918, CHANGES, YEARS)).toBe(true)
    expect(sameBorders(1918, 1915, CHANGES, YEARS)).toBe(true)
  })

  it('counts the year of the change as the new borders', () => {
    expect(sameBorders(1919, 1920, CHANGES, YEARS)).toBe(false)
    expect(sameBorders(1914, 1919, CHANGES, YEARS)).toBe(true)
  })

  it('treats years beyond the archive as its last picture', () => {
    expect(sameBorders(1935, 2020, [...CHANGES, 1960], YEARS)).toBe(true)
  })
})

describe('nearestDifference', () => {
  it('keeps the halves in the order they are in', () => {
    expect(nearestDifference(1918, 1915, CHANGES, RANGE)).toBe(1920)
    expect(nearestDifference(1915, 1918, CHANGES, RANGE)).toBe(1900)
  })

  it('goes the other way at the ends, and gives up on a single picture', () => {
    expect(nearestDifference(2000, 1950, CHANGES, RANGE)).toBe(1920)
    expect(nearestDifference(1100, 1200, CHANGES, RANGE)).toBe(1500)
    expect(nearestDifference(1100, 1200, [], RANGE)).toBeNull()
  })

  it('reaches the stretch before the first change', () => {
    expect(snapshotBefore(1600, CHANGES, RANGE)).toBe(1000)
    expect(snapshotBefore(1200, CHANGES, RANGE)).toBeNull()
  })
})
