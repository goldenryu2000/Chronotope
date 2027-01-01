import { describe, expect, it } from 'vitest'
import {
  ashoreOf, datesOf, mapYears, sequenceAt, stretchAt, subjectOf, titleOf, type Holding,
} from './sequence'

const MAPS = [-300, -100, -1, 100, 300, 400]
const YEARS = { first: -300, last: 400 }

const held = (name: string, from: number, to: number, subjectTo = ''): Holding =>
  ({ name, subjectTo, from, to })
const brief = (holdings: Holding[], maps = MAPS) =>
  sequenceAt(holdings, maps).map((stretch) => [titleOf(stretch), stretch.first, stretch.last])

describe('mapYears', () => {
  it('counts the first map and the last, which the changes may leave out', () => {
    expect(mapYears({ first: -300, last: 2010 }, [-100, 100, 2000])).toEqual([-300, -100, 100, 2000, 2010])
    expect(mapYears({ first: -300, last: 100 }, [-100, 100])).toEqual([-300, -100, 100])
    expect(mapYears({ first: -300, last: 100 }, undefined)).toEqual([-300, 100])
    expect(mapYears(undefined, [100])).toEqual([])
  })
})

describe('sequenceAt', () => {
  it('makes one of neighbouring rows with the same holder, whatever their shape', () => {
    expect(brief([held('Rome', -300, -100), held('Rome', -100, 100), held('Rome', 100, 401)]))
      .toEqual([['Rome', -300, 400]])
  })

  it('keeps a holder who comes back as two entries', () => {
    expect(brief([held('Egypt', -300, -1), held('Rome', -1, 100), held('Egypt', 100, 401)])).toEqual([
      ['Egypt', -300, -100], ['Rome', -1, -1], ['Egypt', 100, 400],
    ])
  })

  it('says when a shape has no name and when there is no shape, and bridges neither', () => {
    expect(brief([held('Rome', -300, -100), held('', -100, -1), held('Rome', 100, 300), held('Rome', 400, 401)]))
      .toEqual([
        ['Rome', -300, -300], ['Drawn, but not named', -100, -100], ['Nothing drawn here', -1, -1],
        ['Rome', 100, 100], ['Nothing drawn here', 300, 300], ['Rome', 400, 400],
      ])
  })

  it('crosses from BCE to CE without a year 0', () => {
    const [before, after] = sequenceAt([held('A', -300, 100), held('B', 100, 401)], MAPS)
    expect(datesOf(before)).toBe('On the first map, 300 BCE, and still in 1 BCE')
    expect(datesOf(after)).toBe('By 100 CE, and still in 400 CE, the last map')
  })

  it('names everyone drawn over the point, in a fixed order, and drops the nameless one', () => {
    const over = [held('Wari', -300, -100), held('Quechua', -300, -100), held('', -300, -100)]
    expect(titleOf(sequenceAt(over, MAPS)[0])).toBe('Quechua and Wari')
    expect(sequenceAt([...over].reverse(), MAPS)).toEqual(sequenceAt(over, MAPS))
  })

  it('has one blank entry for a point nobody drew', () => {
    expect(brief([])).toEqual([['Nothing drawn here', -300, 400]])
    expect(sequenceAt([held('Rome', -300, 401)], [])).toEqual([])
  })
})

describe('datesOf', () => {
  const dates = (holdings: Holding[]) => sequenceAt(holdings, MAPS).map(datesOf)

  it('never states the year of a change', () => {
    expect(dates([held('A', -300, -100), held('B', -100, 100), held('C', 100, 300), held('D', 300, 400), held('E', 400, 401)]))
      .toEqual([
        'On the first map, 300 BCE',
        'By 100 BCE, and still in 1 BCE',
        'On the map of 100 CE only',
        'On the map of 300 CE only',
        'On the last map, 400 CE',
      ])
    expect(dates([held('A', -300, 401)])).toEqual(['On every map, 300 BCE to 400 CE'])
  })
})

describe('subjectOf', () => {
  const subject = (...rows: Holding[]) => subjectOf(sequenceAt(rows, MAPS)[0])

  it('is silent when nobody is named, or the holder is named again', () => {
    expect(subject(held('Egypt', -300, 401))).toBeNull()
    expect(subject(held('Egypt', -300, 401, 'Egypt'))).toBeNull()
  })

  it('says which maps it goes for when that is not all of them', () => {
    expect(subject(held('Egypt', -300, 401, 'Rome'))).toBe('subject to Rome')
    expect(subject(held('Egypt', -300, -100), held('Egypt', -100, -1, 'Rome'), held('Egypt', -1, 401)))
      .toBe('subject to Rome on the map of 100 BCE')
    // The same overlord with a break between is two runs, not one.
    expect(subject(
      held('Egypt', -300, -1, 'Rome'), held('Egypt', -1, 100), held('Egypt', 100, 401, 'Rome'),
    )).toBe('subject to Rome on the maps of 300 BCE to 100 BCE; to Rome on the maps of 100 CE to 400 CE')
  })
})

describe('stretchAt', () => {
  const stretches = sequenceAt([held('A', -300, 100), held('B', 100, 401)], MAPS)

  it('finds the stretch a year is drawn from, between maps and beyond them', () => {
    expect([-4000, -300, -50, -1, 99, 100, 350, 2026].map((year) => stretchAt(stretches, year, YEARS)))
      .toEqual([0, 0, 0, 0, 0, 1, 1, 1])
  })
})

describe('ashoreOf', () => {
  it('says on how many maps, and how far off at the most', () => {
    expect(ashoreOf({ maps: 46, km: 42.3 }, 48))
      .toBe('On 46 of 48 maps, read from the nearest shore, up to 42 km away.')
    expect(ashoreOf({ maps: 1, km: 0.2 }, 48))
      .toBe('On 1 of 48 maps, read from the nearest shore, 1 km away.')
    expect(ashoreOf({ maps: 48, km: 8 }, 48))
      .toBe('On every map, read from the nearest shore, up to 8 km away.')
  })
})
