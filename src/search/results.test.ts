import { describe, expect, it } from 'vitest'
import { buildCatalogue, findByName, findYear, placesOf, suggestions, type FigureTarget } from './results'
import { testIndex, testLayers } from './testIndex'

const offered = new Set(['thinkers', 'gods'])
const catalogue = buildCatalogue(testIndex, offered, testLayers)
const titles = (query: string) => findByName(catalogue, query).map((result) => `${result.label} ${result.title}`)

describe('findByName', () => {
  it('finds a figure in any pack, by a plain spelling or by their other name', () => {
    expect(titles('ibn sina')[0]).toBe('Figure Ibn Sīnā')
    expect(titles('avicenna')).toEqual(['Figure Ibn Sīnā'])
    expect(titles('athena')[0]).toBe('Figure Athena')
  })

  it('gathers a city across whoever ruled it', () => {
    const [place, ...rest] = findByName(catalogue, 'alexandria')
    expect(place).toMatchObject({ title: 'Alexandria', label: 'Place', detail: '2 figures' })
    expect(place.target.kind === 'group' && place.target.members.map((m) => m.figure.slug))
      .toEqual(['philo', 'hypatia'])
    expect(rest.map((result) => result.title)).toEqual(['Philo of Alexandria'])
  })

  it('finds a place by whose it was, after anything named that', () => {
    expect(titles('roman egypt')).toEqual(['Place Alexandria'])
  })

  it('goes straight to the only figure in a place or a tradition', () => {
    expect(findByName(catalogue, 'falsafa')[0]).toMatchObject({
      detail: 'Thinkers · Islamic world · Ibn Sīnā',
      target: { kind: 'figure', figure: { slug: 'ibn-sina' } },
    })
  })

  it('finds traditions, tours and layers', () => {
    expect(titles('greek')).toEqual(['Tradition Greek'])
    expect(titles('grew quiet')).toEqual(['Tour When the Gods Grew Quiet'])
    expect(titles('silk')).toEqual(['Layer Silk Road'])
  })

  it('forgives a slip only when nothing matches as typed', () => {
    expect(titles('hipatia')).toEqual(['Figure Hypatia'])
    // One letter from Pluto, and spelled correctly.
    expect(titles('plato')).toEqual(['Figure Plato', 'Tradition Platonism'])
  })

  it('says what each figure is, where and when', () => {
    expect(findByName(catalogue, 'philo')[0].detail.replaceAll('\u00a0', ' '))
      .toBe('Thinkers · Alexandria, Roman Egypt · c. 15 BCE – 45 CE')
  })

  it('gives every result a key of its own', () => {
    expect(new Set(catalogue.map((entry) => entry.key)).size).toBe(catalogue.length)
  })
})

describe('buildCatalogue', () => {
  it('leaves out a pack or a layer the page cannot open', () => {
    const partial = buildCatalogue(testIndex, new Set(['thinkers']), [])
    expect(findByName(partial, 'taniwha')).toEqual([])
    expect(findByName(partial, 'silk')).toEqual([])
    expect(findByName(partial, 'plato').length).toBeGreaterThan(0)
  })
})

it('keeps two far apart places with one name apart', () => {
  const [pack] = testIndex.packs
  const at = (slug: string, lng: number, lat: number): FigureTarget => ({
    kind: 'figure', pack, figure: { ...pack.figures[0], slug, lng, lat, place: 'Alexandria, somewhere' },
  })
  expect(placesOf([at('a', 29.9, 31.2), at('b', 30, 31), at('c', -77, 38.8)]).map((p) => p.members.length))
    .toEqual([2, 1])
})

describe('findYear', () => {
  const reach = { start: -800, end: 2026 }
  it.each([['350 BCE', -350], ['1492', 1492], ['AD 60', 60], ['-44', -44]])('reads %s', (text, year) => {
    expect(findYear(text, reach).result?.target).toEqual({ kind: 'year', year })
  })
  it('says so when the timeline does not reach', () => {
    expect(findYear('3000 BCE', reach)).toEqual({ outside: true })
    expect(findYear('9'.repeat(500), reach)).toEqual({ outside: true })
  })
  it('leaves names alone', () => {
    expect(findYear('plato', reach)).toEqual({})
    expect(findYear('', reach)).toEqual({})
  })
})

describe('suggestions', () => {
  it('offers people there in that year, the pack already showing last', () => {
    expect(suggestions(testIndex, offered, 'gods', -380).map((result) => result.title))
      .toEqual(['Plato', 'Pluto', 'Athena'])
  })
  it('offers nobody for a year nobody was there', () => {
    expect(suggestions(testIndex, offered, 'gods', -2900)).toEqual([])
  })
})
