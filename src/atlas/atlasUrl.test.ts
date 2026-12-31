import { describe, expect, it } from 'vitest'
import { atlasHref, readAtlasLink } from './atlasUrl'

describe('readAtlasLink', () => {
  it('reads a signed year and a slug', () => {
    expect(readAtlasLink('?year=-350&entity=plato')).toEqual({ year: -350, entity: 'plato' })
  })

  it('drops what is not a year or a slug', () => {
    expect(readAtlasLink('?year=soon&entity=<script>')).toEqual({})
    expect(readAtlasLink('?year=1.5')).toEqual({})
    expect(readAtlasLink('?year=0')).toEqual({})
  })

  it('reads the second year of a split map, as strictly as the first', () => {
    expect(readAtlasLink('?year=1914&beside=1920')).toEqual({ year: 1914, beside: 1920 })
    for (const bad of ['0', '1e3', '19.5', '9999999', ' 1920', '<b>', '']) {
      expect(readAtlasLink(`?year=1914&beside=${encodeURIComponent(bad)}`)).toEqual({ year: 1914 })
    }
  })

  it('takes a journey over a split map when an address asks for both', () => {
    expect(readAtlasLink('?year=-388&beside=1920&entity=plato&stage=3'))
      .toEqual({ year: -388, entity: 'plato', stage: 3 })
  })

  it('reads a stage only as a small whole number, and only of somebody', () => {
    expect(readAtlasLink('?entity=plato&stage=3')).toEqual({ entity: 'plato', stage: 3 })
    expect(readAtlasLink('?stage=3')).toEqual({})
    for (const stage of ['0', '-1', '03', '1.5', '100', '1e1', 'x', '']) {
      expect(readAtlasLink(`?entity=plato&stage=${stage}`)).toEqual({ entity: 'plato' })
    }
  })

  it('reads a point, rounded to about a kilometre', () => {
    expect(readAtlasLink('?year=1450&at=48.21,16.37')).toEqual({ year: 1450, at: { lat: 48.21, lng: 16.37 } })
    expect(readAtlasLink('?at=48.20849%2C16.37208')).toEqual({ at: { lat: 48.21, lng: 16.37 } })
    expect(readAtlasLink('?year=1914&beside=1920&at=-13.5,-72'))
      .toEqual({ year: 1914, beside: 1920, at: { lat: -13.5, lng: -72 } })
  })

  it('gives the one panel to somebody named over a point', () => {
    expect(readAtlasLink('?entity=plato&at=48.21,16.37')).toEqual({ entity: 'plato' })
    expect(readAtlasLink('?entity=<b>&at=48.21,16.37')).toEqual({ at: { lat: 48.21, lng: 16.37 } })
  })

  it('reads nothing from an empty address', () => {
    expect(readAtlasLink('')).toEqual({})
  })
})

describe('atlasHref', () => {
  it('writes the year and the figure after the path', () => {
    expect(atlasHref('world', 'philosophy', { year: -350, entity: 'plato' }))
      .toBe('/world/philosophy?year=-350&entity=plato')
  })

  it('writes a stage only alongside its figure', () => {
    expect(atlasHref('world', 'philosophy', { entity: 'plato', stage: 2 }))
      .toBe('/world/philosophy?entity=plato&stage=2')
    expect(atlasHref('world', 'philosophy', { stage: 2 })).toBe('/world/philosophy')
  })

  it('writes a bare path when there is nothing to add', () => {
    expect(atlasHref('world', 'philosophy')).toBe('/world/philosophy')
  })

  it('writes both years of a split map, the left one first', () => {
    expect(atlasHref('world', 'philosophy', { year: -1, beside: 1920, entity: 'plato' }))
      .toBe('/world/philosophy?year=-1&beside=1920&entity=plato')
  })

  it('writes a point legibly, and never beside a figure', () => {
    expect(atlasHref('world', 'philosophy', { year: 1450, at: { lat: 48.21, lng: 16.37 } }))
      .toBe('/world/philosophy?year=1450&at=48.21,16.37')
    expect(atlasHref('world', 'philosophy', { entity: 'plato', at: { lat: 48.21, lng: 16.37 } }))
      .toBe('/world/philosophy?entity=plato')
  })

  it('round-trips', () => {
    const href = atlasHref('india', 'mythology', { year: 1200, entity: 'indra' })
    expect(readAtlasLink(href.slice(href.indexOf('?')))).toEqual({ year: 1200, entity: 'indra' })
  })
})
