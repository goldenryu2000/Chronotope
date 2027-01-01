import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { SearchIndexSchema } from '../data/schemas'
import {
  atlasPages, currentArtifactUrl, currentTourUrl, dailyPuzzles, entityPages, entityRecord,
  publishedAtlases, regionTitle, searchIndex, tourIndexPages, tourOpening, tourPages,
} from './site'

/** The committed snapshot, read as a build reads it. No database is involved. */
const BASE = 'https://assets.example.com/artifacts'
beforeAll(() => { vi.stubEnv('NEXT_PUBLIC_ARTIFACT_BASE_URL', BASE) })
afterAll(() => { vi.unstubAllEnvs() })

function sources(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name)).map((name) => join(dir, name))
}

describe('a build without a database', () => {
  it('has no page that imports one, directly or through a query', () => {
    const queries = readdirSync('src/read')
      .filter((name) => readFileSync(join('src/read', name), 'utf8').includes("'../db/client'"))
      .map((name) => name.replace(/\.tsx?$/, ''))
    expect(queries).toContain('atlasIndex')

    for (const file of [...sources('app'), 'src/read/site.ts']) {
      const values = readFileSync(file, 'utf8').split(/^(?=import )/m)
        .filter((statement) => statement.startsWith('import ') && !statement.startsWith('import type'))
        .map((statement) => /from '([^']+)'/.exec(statement)?.[1] ?? '')
      for (const from of values) {
        expect(from, file).not.toMatch(/\/db\//)
        expect(queries, `${file} imports ${from}`).not.toContain(from.split('/').at(-1))
      }
    }
  })
})

describe('the committed snapshot', () => {
  it('lists every address once, and has something to say at each', async () => {
    const atlases = await atlasPages()
    expect(atlases).toContainEqual({ region: 'world', pack: 'philosophy' })
    expect(atlases).toContainEqual({ region: 'india', pack: 'mythology' })
    expect(atlases).toContainEqual({ region: 'europe', pack: 'philosophy' })
    expect(await tourIndexPages()).toEqual([
      { region: 'world' }, { region: 'cordoba-to-samarkand' }, { region: 'east-asia' }, { region: 'europe' }, { region: 'india' },
    ])

    for (const { region, pack } of atlases) {
      expect(await currentArtifactUrl('regions', region)).toMatch(new RegExp(`^${BASE}/regions/${region}/[0-9a-f]{16}\\.json$`))
      expect(await currentArtifactUrl('packs', pack)).toMatch(new RegExp(`^${BASE}/packs/${pack}/[0-9a-f]{16}\\.json$`))
    }
    for (const { tour, stop } of await tourPages()) {
      expect(await currentTourUrl(tour)).toMatch(/\/tours\/[a-z0-9-]+\/[0-9a-f]{16}\.json$/)
      expect(await tourOpening(tour, stop.length ? Number(stop[0]) : 1)).not.toBeNull()
    }
    const figures = await entityPages()
    expect(new Set(figures.map((page) => Object.values(page).join('/'))).size).toBe(figures.length)
    for (const page of figures) {
      expect((await entityRecord(page.region, page.pack, page.entity))?.name).toBeTruthy()
    }
  })

  it('leaves no address half written', async () => {
    const text = JSON.stringify([await publishedAtlases(), await searchIndex('world'), await dailyPuzzles()])
    expect(text).not.toContain('{artifacts}')
    for (const { region } of await tourIndexPages()) SearchIndexSchema.parse(await searchIndex(region))
  })

  it('says no to what is not there, prototype names included', async () => {
    expect(await regionTitle('nowhere')).toBeNull()
    expect(await regionTitle('constructor')).toBeNull()
    expect(await entityRecord('constructor', 'philosophy', 'laozi')).toBeNull()
    expect(await entityRecord('india', 'philosophy', 'socrates')).toBeNull()
    expect(await tourOpening('gods-grew-quiet', 99)).toBeNull()
    expect(await tourOpening('gods-grew-quiet', 0)).toBeNull()
  })
})
