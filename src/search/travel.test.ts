import { describe, expect, it } from 'vitest'
import { AtlasViewSchema } from '../data/schemas'
import { frame, project } from '../layout/safeArea'
import { testIndex, testLayers } from './testIndex'
import { figureView, layerView, shownYears, yearFor, type Standing } from './travel'

const [thinkers, gods] = testIndex.packs
const named = (slug: string) => [...thinkers.figures, ...gods.figures].find((figure) => figure.slug === slug)!

const standing: Standing = {
  region: { bbox: [-180, -85, 180, 85], minZoom: 0, maxZoom: 6 },
  year: -1200, pack: 'gods', layers: [],
  viewport: { width: 1440, height: 900 },
  insets: { top: 120, right: 372, bottom: 236, left: 0 },
}

describe('yearFor', () => {
  it('counts from when the pack starts showing them, not from birth', () => {
    expect(shownYears(thinkers, named('hypatia'))).toEqual({ from: 380, to: 415 })
    expect(yearFor(shownYears(thinkers, named('hypatia')), -1200)).toBe(398)
  })
  it('stays in the year on screen when they are there', () => {
    expect(yearFor({ from: -408, to: -348 }, -380)).toBe(-380)
    // Present, but fading in: the middle is better.
    expect(yearFor({ from: -408, to: -348 }, -407)).toBe(-378)
  })
  it('never lands on the year 0', () => {
    expect(yearFor({ from: -20, to: 20 }, 900)).toBe(1)
  })
  it('keeps to the years the region reaches', () => {
    const narrow = { ...gods, range: { start: -500, end: 100 } }
    expect(shownYears(narrow, named('athena'))).toEqual({ from: -500, to: 100 })
  })
})

describe('figureView', () => {
  it('is a whole view: their pack, their year, open, and the lit layers kept', () => {
    const view = figureView(thinkers, named('hypatia'), { ...standing, layers: ['silk-road'] })
    expect(view).toMatchObject({
      pack: 'thinkers', year: 398, entityId: 'hypatia', layers: ['silk-road'],
      camera: { center: [29.92, 31.2] },
    })
    expect(() => AtlasViewSchema.parse(view)).not.toThrow()
  })

  it('goes closer to someone at the edge of the map, until the panel clears them', () => {
    const inland = figureView(thinkers, named('hypatia'), standing).camera!.zoom
    const { center, zoom } = figureView(gods, named('taniwha'), standing).camera!
    expect(zoom).toBeGreaterThan(inland)
    expect(zoom).toBeLessThanOrEqual(6)

    // Where the pin ends up once MapLibre has kept the camera on the map.
    const camera = project(frame(center, zoom, center, standing.viewport, standing.insets, 32), zoom)
    const x = Math.min(camera.x, 512 * 2 ** zoom - 720)
    expect(project(center, zoom).x - x + 720).toBeLessThan(1440 - 372)
  })
})

describe('layerView', () => {
  const [layer] = testLayers
  const extent = testIndex.layers[0].extent
  const range = { start: -3000, end: 2026 }

  it('lights the layer beside any already lit, at a year it draws', () => {
    const view = layerView(layer, extent, range, { ...standing, layers: ['other'] })
    expect(view).toMatchObject({ pack: 'gods', year: 660, entityId: null, layers: ['other', 'silk-road'] })
  })
  it('stays in the year on screen when the layer draws in it', () => {
    expect(layerView(layer, extent, range, { ...standing, year: 700 }).year).toBe(700)
  })
  it('takes a year the pack on screen can show', () => {
    const { year } = layerView(layer, extent, { start: 1000, end: 2026 }, standing)
    expect(year).toBe(1225)
  })
  it('fits all of it between the overlays', () => {
    const { zoom } = layerView(layer, extent, range, standing).camera!
    const width = project([extent[2], 0], zoom).x - project([extent[0], 0], zoom).x
    expect(width).toBeLessThanOrEqual(1440 - 372)
  })
})
