import { gzipSync } from 'node:zlib'
import { eq } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import { db } from '../db/client'
import { packs, regions } from '../db/schema'
import { seedRegionsAndPacks } from '../db/testSeed'
import { contains } from '../lib/bbox'
import { publishRegion } from '../publish/publishPack'
import { memoryStorage } from '../publish/storage'
import { seedTours } from '../../scripts/seed-tours'
import { toursOnRegion } from './currentTour'
import { layersOnRegion } from './regionLayers'
import { otherName, searchIndex } from './searchIndex'
import { publishAllTours } from './testSupport'

describe('searchIndex', () => {
  beforeAll(async () => {
    await seedRegionsAndPacks()
    await seedTours()
    for (const region of await db.select().from(regions)) await publishRegion(region.id, memoryStorage())
    await publishAllTours()
  })

  it('holds every figure, tour and layer on the region, and stays small', async () => {
    const index = await searchIndex('world')
    expect(index.packs.map((pack) => pack.slug)).toEqual(['creatures', 'inventions', 'mythology', 'philosophy'])
    expect(index.packs.flatMap((pack) => pack.figures)).toHaveLength(442)
    // Every published tour, on the plate it walks and no other.
    expect(index.tours.map((tour) => tour.slug)).toEqual((await toursOnRegion('world')).map((tour) => tour.slug))
    expect(index.tours.length).toBeGreaterThan(0)
    expect(index.layers.map((layer) => layer.slug).sort())
      .toEqual((await layersOnRegion('world')).map((layer) => layer.slug).sort())
    expect(gzipSync(JSON.stringify(index)).length).toBeLessThan(20_000)
  })

  it('stores last years inclusively, as the artifacts do', async () => {
    const philosophy = (await searchIndex('world')).packs.find((pack) => pack.slug === 'philosophy')!
    expect(philosophy.figures.find((figure) => figure.slug === 'hypatia')).toMatchObject({ start: 360, end: 415 })
    expect(philosophy).toMatchObject({ activeOffset: 20, range: { start: -800, end: 2026 } })
  })

  it('keeps to the plate: its figures, its traditions, its part of each layer', async () => {
    const bbox = [66, 5, 97.6, 37.6] as const
    const index = await searchIndex('india')
    expect(index.packs.length).toBeGreaterThan(0)
    for (const pack of index.packs) {
      expect(pack.figures.every((figure) => contains(bbox, figure.lng, figure.lat))).toBe(true)
      const used = new Set(pack.figures.flatMap((figure) => figure.traditions))
      expect(used.size).toBe(pack.traditions.length)
    }
    for (const { extent } of index.layers) {
      expect(contains(bbox, extent[0], extent[1]) && contains(bbox, extent[2], extent[3])).toBe(true)
    }
    expect(index.tours.map((tour) => tour.slug)).toEqual((await toursOnRegion('india')).map((tour) => tour.slug))
  })

  it('leaves out a pack that was never published', async () => {
    const [pack] = await db.select().from(packs).where(eq(packs.slug, 'creatures'))
    await db.update(packs).set({ currentVersionId: null }).where(eq(packs.id, pack.id))
    try {
      expect((await searchIndex('world')).packs.map((entry) => entry.slug)).not.toContain('creatures')
    } finally {
      await db.update(packs).set({ currentVersionId: pack.currentVersionId }).where(eq(packs.id, pack.id))
    }
  })

  it('is empty for a region that does not exist', async () => {
    expect(await searchIndex('atlantis')).toEqual({ packs: [], tours: [], layers: [] })
  })
})

describe('otherName', () => {
  const wiki = (title: string) => `https://en.wikipedia.org/wiki/${title}`
  it.each([
    ['Ibn Sīnā', 'Avicenna', 'Avicenna'],
    ['Zhuangzi', 'Zhuang_Zhou', 'Zhuang Zhou'],
    ['Kālī', 'Kali', undefined],
    ['Jupiter', 'Jupiter_(god)', undefined],
    ['Kūkai', 'K%C5%ABkai', undefined],
    ['Diogenes of Sinope', 'Diogenes', undefined],
    ['Broken', '%E0%A4%A', undefined],
  ])('%s, from %s', (name, title, expected) => {
    expect(otherName(name, wiki(title))).toBe(expected)
  })
})
