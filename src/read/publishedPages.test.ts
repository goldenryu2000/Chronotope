import { beforeAll, describe, expect, it } from 'vitest'
import { eq } from 'drizzle-orm'
import { db } from '../db/client'
import { regions, tours } from '../db/schema'
import { seedRegionsAndPacks } from '../db/testSeed'
import { seedTours } from '../../scripts/seed-tours'
import { atlasPages, tourIndexPages, tourPages } from './publishedPages'
import { publishRegion } from '../publish/publishPack'
import { memoryStorage } from '../publish/storage'
import { publishAllTours } from './testSupport'

describe('the pages a build renders', () => {
  beforeAll(async () => {
    await seedRegionsAndPacks()
    await seedTours()
    await publishAllTours()
    // A region is listed only once it has an artifact of its own.
    for (const region of await db.select().from(regions)) await publishRegion(region.id, memoryStorage())
  })

  it('lists every pack on every plate, nested plates included', async () => {
    const pages = await atlasPages()
    expect(pages).toContainEqual({ region: 'world', pack: 'philosophy' })
    expect(pages).toContainEqual({ region: 'india', pack: 'mythology' })
    expect(new Set(pages.map((page) => JSON.stringify(page))).size).toBe(pages.length)
    expect(await tourIndexPages()).toEqual([{ region: 'world' }, { region: 'india' }])
  })

  it('lists a tour once bare and once per stop', async () => {
    const stops = (await tourPages()).filter((page) => page.tour === 'gods-grew-quiet')
    expect(stops.map((page) => page.stop)).toEqual([
      [], ...Array.from({ length: 13 }, (_, index) => [String(index + 1)]),
    ])
    expect(stops.every((page) => page.region === 'world')).toBe(true)
  })

  it('leaves out a tour that was never published', async () => {
    const [row] = await db.select().from(tours).where(eq(tours.slug, 'who-am-i'))
    await db.update(tours).set({ currentVersionId: null }).where(eq(tours.id, row.id))
    try {
      expect((await tourPages()).map((page) => page.tour)).not.toContain('who-am-i')
    } finally {
      await db.update(tours).set({ currentVersionId: row.currentVersionId }).where(eq(tours.id, row.id))
    }
  })
})
