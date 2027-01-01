import { describe, expect, it } from 'vitest'
import { boxOf, covers, fromShore, nearestSpot, type Box, type Land } from './shore'

/** A rectangle in kilometres from the point asked about, which is always 0, 0. */
const block = (left: number, top: number, right: number, bottom: number) =>
  [[{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }, { x: left, y: top }]]

const MAPS = [100, 200, 300, 400]
const land = (name: string, year: number, ...[left, top, right, bottom]: [number, number, number, number]): Land => {
  const rings = block(left, top, right, bottom)
  return { name, subjectTo: '', from: year, to: year + 100, rings, box: boxOf(rings) }
}
/** The same land on each of these maps. */
const on = (years: number[], name: string, ...at: [number, number, number, number]) =>
  years.map((year) => land(name, year, ...at))
const said = (lands: Land[], plate?: Box) =>
  fromShore(lands, MAPS, plate).map(({ name, from, km }) => [name, from, Math.round(km)])

/** Mainland running east, drawn over the point where the coast is right. */
const HOME: [number, number, number, number] = [-2, -80, 80, 80]
/** The same mainland with its coast drawn 30 km too far in. */
const SHORT: [number, number, number, number] = [30, -80, 80, 80]

it('leaves out a hole, and counts an island in it', () => {
  const rings = [0, 20, 40].flatMap((at) => block(at, at, 100 - at, 100 - at))
  expect([10, 30, 50, 90, 110].map((at) => covers(rings, at, at))).toEqual([true, false, true, true, false])
})

describe('nearestSpot', () => {
  it('finds the middle of an edge, not its nearer end', () => {
    expect(nearestSpot(block(5, -40, 60, 90))).toEqual({ x: 5, y: 0, km: 5 })
  })

  it('finds a corner, a slanted edge, and the shore of a hole', () => {
    expect(nearestSpot(block(3, 4, 9, 9))).toMatchObject({ x: 3, y: 4, km: 5 })
    const slant = nearestSpot([[{ x: 10, y: 0 }, { x: 0, y: 10 }, { x: 10, y: 10 }, { x: 10, y: 0 }]])
    expect(slant.km).toBeCloseTo(Math.SQRT1_2 * 10)
    expect(nearestSpot([...block(-50, -50, 50, 50), ...block(-7, -9, 20, 20)]).km).toBe(7)
  })

  it('is no distance from a point it covers, and survives a ring with a doubled corner', () => {
    expect(nearestSpot(block(-1, -1, 1, 1)).km).toBe(0)
    expect(nearestSpot([[{ x: 3, y: 4 }, { x: 3, y: 4 }]]).km).toBe(5)
    expect(nearestSpot([]).km).toBe(Infinity)
  })
})

describe('fromShore', () => {
  it('fills the maps that miss, from the land the others draw the place on', () => {
    const lands = [...on([100, 300], 'Athens', ...HOME), land('Athens', 200, ...SHORT), land('Rome', 400, ...SHORT)]
    expect(said(lands)).toEqual([['Athens', 200, 30], ['Rome', 400, 30]])
    expect(fromShore(lands, MAPS)[1]).toMatchObject({ from: 400, to: 401 })
  })

  it('answers for a place no map draws only when they all but touch it', () => {
    expect(said(on(MAPS, 'Egypt', 8, -80, 80, 80))).toHaveLength(4)
    expect(said(on(MAPS, 'Malaya', 11, -80, 80, 80))).toEqual([])
  })

  it('leaves the open sea alone, and land past the furthest shore', () => {
    expect(said([])).toEqual([])
    expect(said(on(MAPS, 'Norway', 40, -80, 80, 80))).toEqual([])
    expect(said([...on([100, 200, 300], 'Crete', ...HOME), land('Greece', 400, 50, -80, 80, 80)])).toEqual([])
  })

  it('does not take one map’s word for where a place is', () => {
    expect(said([land('Albania', 100, 9, -80, 80, 80), ...on([200, 300, 400], 'Albania', 16, -80, 80, 80)]))
      .toEqual([])
    expect(said([land('Albania', 100, ...HOME), ...on([200, 300, 400], 'Albania', 16, -80, 80, 80)]))
      .toEqual([])
  })

  it('never crosses water the better maps draw', () => {
    // An island under the point and a mainland from 18 km; the last map forgot the island.
    const lands = [
      ...on([100, 200, 300], 'Samos', -6, -6, 6, 6), ...on(MAPS, 'Turkey', 18, -80, 80, 80),
    ]
    expect(said(lands)).toEqual([])
  })

  it('says nothing on a strait, where the maps differ over the nearer side', () => {
    expect(said([
      ...on([100, 200], 'Europe', -80, -80, -7, 80), ...on([300, 400], 'Asia', 7, -80, 80, 80),
    ])).toEqual([])
  })

  it('says nothing between two holders nearly as near, and is not put off by one across water', () => {
    const drawn = on([100, 200, 300], 'Thrace', -2, -80, 80, 80)
    const near = land('Bulgaria', 400, 7, -80, 80, 0)
    expect(said([...drawn, near, land('Turkey', 400, 7, 9, 80, 80)])).toEqual([])
    expect(said([...drawn, near, land('Turkey', 400, 7, 40, 80, 80)])).toEqual([['Bulgaria', 400, 7]])
    expect(said([...drawn, near, land('Turkey', 400, -80, -80, -12, 80)])).toEqual([['Bulgaria', 400, 7]])
  })

  it('keeps an inland blank blank, however near the neighbour', () => {
    const inland = on([100, 200, 300], 'Persia', -80, -80, 80, 80)
    expect(said([...inland, land('Persia', 400, 5, -80, 80, 80)])).toEqual([])
  })

  it('does not take the edge of the plate for the sea', () => {
    const cut = [...on([100, 200, 300], 'Persia', -4, -80, 80, 80), land('Persia', 400, 5, -80, 80, 80)]
    expect(said(cut)).toHaveLength(1)
    expect(said(cut, { left: -4, top: -90, right: 90, bottom: 90 })).toEqual([])
  })

  it('repeats an unnamed shore as unnamed, and keeps whom a holder answered to', () => {
    const subject = { ...land('Egypt', 200, ...SHORT), subjectTo: 'Rome' }
    const lands = [...on([300, 400], 'Egypt', ...HOME), land('', 100, ...SHORT), subject]
    expect(fromShore(lands, MAPS)).toMatchObject([{ name: '', from: 100 }, { name: 'Egypt', subjectTo: 'Rome' }])
  })
})
