import { describe, expect, it } from 'vitest'
import type { SearchIndex } from '../../data/schemas'
import type { RegionLayer } from '../../read/regionLayers'
import type { ReaderStop } from './readerTour'
import { factsFrom, finished, playableStop, stopFrom, whyNot, type OnScreen } from './stops'

const figure = {
  slug: 'ada', name: 'Ada', start: -420, end: -350, lng: 20, lat: 40, place: 'Northport', traditions: [],
}
const index: SearchIndex = {
  packs: [{
    slug: 'one', title: 'One', activeOffset: 20, range: { start: -1000, end: 500 }, traditions: [],
    figures: [figure, { ...figure, slug: 'late', name: 'Late', start: -21, end: 60 }],
  }, {
    slug: 'hidden', title: 'Hidden', activeOffset: 0, range: { start: -1000, end: 500 }, traditions: [], figures: [figure],
  }],
  tours: [],
  layers: [{ slug: 'road', extent: [60, 30, 100, 45] }],
}
const layer = (slug: string, start: number, end: number) =>
  ({ slug, name: `The ${slug}`, kind: 'trade', paletteSlot: 1, valid: { start, end }, note: '', artifactUrl: '' }) satisfies RegionLayer
const facts = factsFrom(
  { id: 'plate', bbox: [0, 0, 120, 60] }, index, [{ slug: 'one' }],
  [layer('road', -130, 400), layer('unmeasured', -1000, 500)],
)

const screen: OnScreen = { pack: 'one', year: -380, entityId: 'ada', layers: [] }
const aim = { center: [20, 40] as [number, number], zoom: 4 }
const stop: ReaderStop = {
  pack: 'one', year: -380, entityId: 'ada', layers: [], camera: aim, title: '', text: '',
}

describe('the view on screen as a stop', () => {
  it('is taken as it stands when it is already an honest one', () => {
    expect(stopFrom(screen, { center: [22.123456, 41], zoom: 4.5678 }, facts)).toEqual({
      pack: 'one', year: -380, entityId: 'ada', layers: [], camera: { center: [22.12, 41], zoom: 4.57 },
    })
  })

  it('is brought to whoever it is about, from a camera showing the whole world', () => {
    for (const center of [[100, 10], [-170, -80], [0, 0], [119, 59]] as [number, number][]) {
      const view = stopFrom(screen, { center, zoom: 1.6 }, facts)
      expect('reason' in view).toBe(false)
      expect(whyNot(view as ReaderStop, facts)).toBeNull()
    }
  })

  it('steps off the year a pin is wholly faded in, and never into year 0', () => {
    expect(stopFrom({ ...screen, year: -400 }, aim, facts)).toMatchObject({ year: -399 })
    expect(stopFrom({ ...screen, year: -350 }, aim, facts)).toMatchObject({ year: -351 })
    expect(stopFrom({ ...screen, year: -1, entityId: 'late' }, aim, facts)).toMatchObject({ year: 1 })
  })

  it('says in words why somebody cannot be a stop', () => {
    expect(stopFrom({ ...screen, year: 100 }, aim, facts)).toEqual({
      reason: 'Ada is not on the map in 100 CE. The map shows them from 400 BCE to 350 BCE.',
    })
    expect(stopFrom({ ...screen, entityId: 'nobody' }, aim, facts)).toEqual({ reason: 'That figure is not on this map.' })
    expect(stopFrom({ ...screen, pack: 'hidden' }, aim, facts)).toEqual({ reason: 'That collection is not on this map.' })
    expect(stopFrom({ ...screen, entityId: null }, aim, facts)).toMatchObject({ reason: expect.stringMatching(/^Open someone/) })
  })

  it('keeps the layers that are drawn and leaves out the rest', () => {
    const lit = { ...screen, layers: ['road', 'unmeasured'] }
    expect(stopFrom(lit, aim, facts)).toMatchObject({ layers: [] })
    const view = stopFrom({ ...lit, entityId: null, year: 200 }, { center: [0, 0], zoom: 3 }, facts)
    expect(view).toMatchObject({ entityId: null, layers: ['road'], camera: { center: [52.5, 22.5] } })
    expect(stopFrom({ ...lit, entityId: null }, aim, facts)).toMatchObject({ reason: expect.stringMatching(/not drawn in 380 BCE/) })
  })
})

describe('a tour made of them', () => {
  it('fills in what was left blank and leaves out what cannot be shown', () => {
    expect(finished({ title: ' ', stops: [stop, { ...stop, year: 300 }, { ...stop, pack: 'gone' }] }, facts))
      .toEqual({ title: 'Untitled tour', stops: [{ ...stop, title: 'Ada' }] })
  })

  it('takes the place from the atlas and the words from the reader', () => {
    expect(playableStop({ ...stop, title: 'Mine', text: 'Words' }, facts))
      .toMatchObject({ title: 'Mine', narration: 'Words', locationLabel: 'Northport, 380 BCE' })
    expect(playableStop({ ...stop, entityId: null, layers: ['road'], year: 200 }, facts).locationLabel)
      .toBe('The road, 200 CE')
  })

  it('refuses a camera or a layer a link invented', () => {
    expect(whyNot({ ...stop, camera: { center: [110, 10], zoom: 3 } }, facts)).toMatch(/turned away/)
    expect(whyNot({ ...stop, camera: { center: [-100, 40], zoom: 3 } }, facts)).toMatch(/turned away/)
    expect(whyNot({ ...stop, layers: ['constructor'] }, facts)).toMatch(/layer/)
    expect(whyNot({ ...stop, year: 2000 }, facts)).not.toBeNull()
  })
})
