import { describe, expect, it } from 'vitest'
import { distanceKm } from '../lib/geo'
import {
  dateOfDay, dayAt, FIRST_DAY, parseDate, requestedDay, scheduleThrough, todayFrom, type PoolEntry,
} from './schedule'

/** Shaped like the real pool: one big pack, two smaller, scattered over the world. */
function pool(size: number, prefix = 'f'): PoolEntry[] {
  return Array.from({ length: size }, (_, i) => ({
    key: `${prefix}${i}`,
    pack: ['a', 'b', 'b', 'c'][i % 4],
    lng: ((i * 137) % 340) - 170,
    lat: ((i * 53) % 120) - 50,
  }))
}

describe('the calendar', () => {
  it('counts whole UTC days from the first', () => {
    expect(dayAt(Date.parse(`${FIRST_DAY}T00:00:00Z`))).toBe(0)
    expect(dayAt(Date.parse(`${FIRST_DAY}T23:59:59.999Z`))).toBe(0)
    expect(dayAt(Date.parse('2027-01-01T00:00:00Z'))).toBe(1)
    expect(dayAt(Date.parse('2026-12-30T23:59:59Z'))).toBe(-1)
  })

  it('names a day and reads the name back, over a leap day', () => {
    for (const day of [0, 1, 365, 424, 425, 5000]) expect(parseDate(dateOfDay(day))).toBe(day)
    expect(parseDate('2028-02-29')).not.toBeNull()
  })

  it('refuses anything that is not a real date', () => {
    for (const bad of ['', '2027-02-30', '2027-1-5', '2027-13-01', ' 2027-01-05', '2027-01-05T00:00', '<script>', '99999-01-01']) {
      expect(parseDate(bad)).toBeNull()
    }
  })

  it('plays a past day by address, and today for the rest', () => {
    expect(requestedDay(dateOfDay(3), 10)).toBe(3)
    expect(requestedDay(dateOfDay(10), 10)).toBe(10)
    expect(requestedDay(dateOfDay(11), 10)).toBeNull()
    expect(requestedDay('2020-01-01', 10)).toBeNull()
    expect(requestedDay('nonsense', 10)).toBeNull()
    expect(requestedDay(null, 10)).toBeNull()
  })

  it('does not believe a clock behind the build, or an absurd one', () => {
    expect(todayFrom(0, 40)).toBe(40)
    expect(todayFrom(Date.parse(`${dateOfDay(41)}T05:00:00Z`), 40)).toBe(41)
    expect(todayFrom(0, -1)).toBe(0)
    // Bounded, or the schedule would be walked for a million years.
    expect(todayFrom(Date.parse('9999-01-01T00:00:00Z'), 40)).toBeLessThan(10_000)
  })
})

describe('scheduleThrough', () => {
  const figures = pool(200)

  it('is the same for everyone, in whatever order the pool arrives', () => {
    expect(scheduleThrough([...figures].reverse(), 150).map((f) => f.key))
      .toEqual(scheduleThrough(figures, 150).map((f) => f.key))
  })

  it('does not change a day when a later one is asked for', () => {
    expect(scheduleThrough(figures, 500).slice(0, 101)).toEqual(scheduleThrough(figures, 100))
  })

  it('plays everybody once before anybody twice', () => {
    const days = scheduleThrough(figures, 399).map((f) => f.key)
    expect(new Set(days.slice(0, 200)).size).toBe(200)
    expect(new Set(days.slice(200)).size).toBe(200)
  })

  it('does not bring a figure back within a month of the pool running out', () => {
    const days = scheduleThrough(figures, 399).map((f) => f.key)
    for (let i = 1; i < days.length; i++) {
      expect(days.slice(Math.max(0, i - 30), i)).not.toContain(days[i])
    }
  })

  it('changes pack and part of the world from one day to the next', () => {
    const days = scheduleThrough(figures, 150)
    for (let i = 1; i < days.length; i++) {
      expect(days[i].pack).not.toBe(days[i - 1].pack)
      expect(distanceKm(days[i], days[i - 1])).toBeGreaterThanOrEqual(2500)
    }
  })

  it('mostly keeps its days when figures are added', () => {
    const before = scheduleThrough(figures, 100)
    const after = scheduleThrough([...figures, ...pool(5, 'new')], 100)
    const moved = before.filter((figure, day) => figure.key !== after[day].key).length
    expect(moved).toBeLessThan(35)
  })

  it('keeps every day before newcomers join, even when they change whose turn it is', () => {
    const before = scheduleThrough(figures, 300)
    const pack = pool(120, 'new').map((figure) => ({ ...figure, pack: 'd' }))
    for (const from of [40, 210]) {
      const after = scheduleThrough([...figures, ...pack.map((figure) => ({ ...figure, from }))], 300)
      expect(after.slice(0, from)).toEqual(before.slice(0, from))
      expect(after.slice(from).some((figure) => figure.pack === 'd')).toBe(true)
      // Nobody plays twice in the pass the newcomers arrived in.
      const pass = after.slice(Math.floor(from / 200) * 200, 300).map((figure) => figure.key)
      expect(new Set(pass).size).toBe(pass.length)
    }
  })

  it('copes with a pool too small to obey the rules', () => {
    expect(scheduleThrough([], 5)).toEqual([])
    expect(scheduleThrough(pool(1), 3).map((f) => f.key)).toEqual(['f0', 'f0', 'f0', 'f0'])
  })
})
