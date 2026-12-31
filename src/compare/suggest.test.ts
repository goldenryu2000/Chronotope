import type { Polygon } from 'geojson'
import { describe, expect, it, vi } from 'vitest'
import { reaches, suggestYear, type Ground } from './suggest'

const CHANGES = [1400, 1492, 1500, 1530]
const RANGE = { start: 1000, end: 2026 }
const ground = (name: string, from: number, to: number, seen = true): Ground =>
  ({ name, from, to, inView: () => seen })

describe('suggestYear', () => {
  const ask = { changes: CHANGES, range: RANGE }

  it('offers the next change when the map cannot say what it holds', () => {
    expect(suggestYear({ ...ask, year: 1400, ground: null })).toBe(1492)
  })

  it('passes over changes the reader is not looking at', () => {
    expect(suggestYear({
      ...ask,
      year: 1400,
      ground: [
        ground('Burgundy', 1400, 1492, false),
        ground('Aztec Empire', 1400, 1530),
        ground('New Spain', 1530, 2000),
      ],
    })).toBe(1530)
  })

  it('prefers a name that comes or goes to a line that moves', () => {
    expect(suggestYear({
      ...ask,
      year: 1400,
      ground: [ground('Castile', 1400, 1492), ground('Castile', 1492, 1530), ground('Spain', 1530, 2000)],
    })).toBe(1530)
  })

  it('settles for a line that moves', () => {
    expect(suggestYear({
      ...ask, year: 1400, ground: [ground('Castile', 1000, 1500), ground('Castile', 1500, 2011)],
    })).toBe(1500)
  })

  it('looks back when nothing later differs', () => {
    expect(suggestYear({
      ...ask, year: 1600, ground: [ground('Inca', 1492, 1530), ground('Peru', 1530, 2011)],
    })).toBe(1500)
  })

  it('never offers the year it was asked about, nor one off the timeline', () => {
    for (const year of [1000, 1399, 1530, 2026]) {
      const offer = suggestYear({ ...ask, changes: [], year, ground: [] })
      expect(offer).not.toBe(year)
      expect(offer).toBeGreaterThanOrEqual(RANGE.start)
      expect(offer).toBeLessThanOrEqual(RANGE.end)
    }
  })

  it('decodes a shape at most once', () => {
    const item = ground('Burgundy', 1400, 1492, false)
    const inView = vi.spyOn(item, 'inView')
    suggestYear({ ...ask, year: 1400, ground: [item] })
    expect(inView).toHaveBeenCalledTimes(1)
  })
})

describe('reaches', () => {
  const square = (low: number, high: number): Polygon => ({
    type: 'Polygon',
    coordinates: [[[low, low], [high, low], [high, high], [low, high], [low, low]]],
  })

  it('sees an edge in the box, a box inside the shape, and neither', () => {
    expect(reaches(square(5, 20), [0, 0, 10, 10])).toBe(true)
    expect(reaches(square(-50, 50), [0, 0, 10, 10])).toBe(true)
    expect(reaches(square(20, 30), [0, 0, 10, 10])).toBe(false)
  })
})
