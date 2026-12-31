import { describe, expect, it } from 'vitest'
import { project } from '../layout/safeArea'
import { atStage, fitsPlate, formatDates, legPath, legsOf, partOf, stageCamera } from './journey'
import { LifeSchema, stageYear, type Stage } from './schema'

const stage = (over: Partial<Stage> = {}): Stage => ({
  place: 'Athens', lng: 23.7, lat: 38, year: -400, dating: 'exact', certainty: 'attested',
  text: 'Something happened here, and it is known.', sources: [{ title: 'A', url: 'https://example.org/a' }],
  ...over,
})
const syracuse = { place: 'Syracuse', lng: 15.3, lat: 37.1 }
const life = (stages: Stage[]) => ({
  pack: 'philosophy', entity: 'plato', span: { start: -428, end: -348 },
  note: 'What this account rests on, in a line.', stages,
})

describe('LifeSchema', () => {
  const good = life([stage(), stage({ ...syracuse, year: -388 })])
  const refuses = (value: unknown) => expect(LifeSchema.safeParse(value).success).toBe(false)

  it('takes a well-formed journey and fills in the dating', () => {
    const bare = { ...good.stages[0], dating: undefined }
    expect(LifeSchema.parse({ ...good, stages: [bare, good.stages[1]] })).toEqual(good)
  })

  it('refuses what a journey may not say', () => {
    const second = good.stages[1]
    refuses({ ...good, extra: 1 })
    refuses(life([stage()]))
    refuses(life([stage({ year: 0 }), second]))
    refuses(life([stage({ year: -380 }), second]))
    refuses(life([stage({ lat: 91 }), second]))
    refuses(life([stage(), stage({ year: -388 })]))
    refuses(life([stage({ sources: [] }), second]))
    refuses(life([stage({ sources: [{ title: 'A', url: 'http://example.org' }] }), second]))
    refuses(life([stage({ sources: [{ title: 'A', url: 'javascript:alert(1)' }] }), second]))
    refuses(life([stage({ dating: 'undated' }), second]))
    refuses(life([stage({ endYear: -400 }), second]))
  })

  it('wants a year outside the lifetime explained', () => {
    const late = stage({ ...syracuse, year: -340 })
    refuses(life([stage(), late]))
    expect(LifeSchema.safeParse(life([stage(), { ...late, dateNote: 'The sources disagree here.' }])).success).toBe(true)
  })
})

describe('dates', () => {
  it('says them as a reader would', () => {
    expect(formatDates({ year: -384, dating: 'exact' })).toBe('384 BCE')
    expect(formatDates({ year: 1014, endYear: 1015, dating: 'about' })).toBe('c. 1014 to 1015 CE')
    expect(formatDates({ year: -5, endYear: 9, dating: 'exact' })).toBe('5 BCE to 9 CE')
    expect(formatDates({ year: -497, endYear: -484, dating: 'undated' })).toBe('Undated, between 497 and 484 BCE')
  })

  it('stands in the middle of a window, and never in year 0', () => {
    expect(stageYear({ year: -400, endYear: -390 })).toBe(-400)
    expect(stageYear({ year: -400, endYear: -390, dating: 'undated' })).toBe(-395)
    expect(stageYear({ year: -1, endYear: 1, dating: 'undated' })).toBe(1)
  })

  it('knows when the reader has left the stage', () => {
    const at = stage({ endYear: -390 })
    expect([-401, -400, -390, -389].map((year) => atStage(at, year))).toEqual([false, true, true, false])
  })
})

describe('the route', () => {
  const [a, b] = [stage(), stage({ ...syracuse, year: -388 })]

  it('joins its ends, and keeps out and back apart', () => {
    const out = legPath(a, b)
    expect(out[0][0]).toBeCloseTo(a.lng)
    expect(out.at(-1)![1]).toBeCloseTo(b.lat)
    // The straight line between them, at the same longitude as the middle.
    const middle = (path: [number, number][]) => path[path.length / 2 | 0][1]
    expect(Math.sign(middle(out) - 37.55)).toBe(-Math.sign(middle(legPath(b, a)) - 37.55))
  })

  it('bows a repeated leg further, so three voyages are three lines', () => {
    const legs = legsOf({ stages: [a, b, a, b] })
    expect(legs[0].path[16]).not.toEqual(legs[2].path[16])
  })

  it('is only as sure as its less certain end', () => {
    expect(legsOf({ stages: [a, stage({ ...syracuse, certainty: 'disputed' }), a] }).map((leg) => leg.sure))
      .toEqual([false, false])
    expect(legsOf({ stages: [a, b] })[0].sure).toBe(true)
  })

  it('draws a share of a path', () => {
    const path: [number, number][] = [[0, 0], [2, 0], [4, 0]]
    expect(partOf(path, 0)).toEqual([[0, 0], [0, 0]])
    expect(partOf(path, 0.75)).toEqual([[0, 0], [2, 0], [3, 0]])
    expect(partOf(path, 1)).toEqual(path)
  })

  it('is offered only on a plate that holds all of it', () => {
    expect(fitsPlate({ stages: [a, b] }, [10, 30, 30, 45])).toBe(true)
    expect(fitsPlate({ stages: [a, b] }, [20, 30, 30, 45])).toBe(false)
  })
})

describe('stageCamera', () => {
  const frame = {
    region: { minZoom: 0, maxZoom: 6 },
    viewport: { width: 1440, height: 900 },
    insets: { top: 80, right: 380, bottom: 140, left: 20 },
  }

  it('holds both ends of the leg on screen, and promises the arrival', () => {
    const [a, b] = [stage(), stage({ ...syracuse, year: -388 })]
    const target = stageCamera({ stages: [a, b] }, 1, frame)
    expect(target.subject).toEqual([b.lng, b.lat])
    const free = { width: 1440 - 400, height: 900 - 220 }
    const [p, q] = [a, b].map((at) => project([at.lng, at.lat], target.zoom))
    expect(Math.abs(p.x - q.x)).toBeLessThan(free.width)
    expect(Math.abs(p.y - q.y)).toBeLessThan(free.height)
  })

  it('stands back at the opening stage and on the shortest step', () => {
    const [a, b] = [stage(), stage({ place: 'Next door', lng: 23.71, lat: 38.01, year: -399 })]
    expect(stageCamera({ stages: [a, b] }, 0, frame).zoom).toBeLessThan(stageCamera({ stages: [a, b] }, 1, frame).zoom)
    expect(stageCamera({ stages: [a, b] }, 1, frame).zoom).toBeLessThan(6)
  })
})
