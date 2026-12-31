import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { buildPuzzles } from '../daily/buildPuzzles'
import type { Puzzle } from '../daily/puzzle'
import { dayAt } from '../daily/schedule'
import type { Era, Region } from '../data/schemas'
import { db } from '../db/client'
import { boundaries, packs, regions } from '../db/schema'
import { mappedYear } from '../map/borderFilter'
import { renderPack } from '../publish/renderPack'
import { renderRegion } from '../publish/renderRegion'
import { resolveEras } from '../timeline/resolveEras'
import { publishedAtlases } from './atlasIndex'

/** Everything the daily puzzle is made of, read once at build. */
export interface Daily {
  region: Region
  /** How each pack shapes the timeline here. */
  packs: { slug: string; eras: readonly Era[] }[]
  puzzles: Puzzle[]
  /** The day these were read, which no honest clock can be behind. */
  builtDay: number
}

/** How far off its own coast a pin may stand and still belong to it, in degrees. */
const COAST = 0.3

/**
 * The puzzles for the first region published, which is the widest map there
 * is. No slug is named: a region is a row like any other.
 *
 * Read from rows, like the entity pages, but only for packs an atlas opens
 * on, since the reveal links into one. Null when nothing has been published.
 */
async function loadDaily(): Promise<Daily | null> {
  const [first] = await publishedAtlases()
  if (!first) return null

  const [regionRow] = await db.select({ id: regions.id }).from(regions)
    .where(eq(regions.slug, first.slug)).limit(1)
  const packRows = await db.select({ id: packs.id }).from(packs)
    .where(and(inArray(packs.slug, first.packs.map((pack) => pack.slug)), isNotNull(packs.currentVersionId)))
    .orderBy(packs.slug)

  const region = await renderRegion(regionRow.id)
  const rendered = await Promise.all(packRows.map((row) => renderPack(row.id)))

  const territoryAt = async (lng: number, lat: number, year: number) => {
    const point = sql`ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326)`
    // The smallest that covers it, where they nest; the nearest, where the
    // simplified coastline has left a harbour standing in the sea.
    const [row] = await db.select({ name: boundaries.name }).from(boundaries)
      .where(sql`${boundaries.valid} @> ${mappedYear(year, region.borderYears)}::int
        and ${boundaries.name} <> '' and ST_DWithin(${boundaries.geom}, ${point}, ${COAST}::float8)`)
      .orderBy(sql`ST_Distance(${boundaries.geom}, ${point}), ST_Area(${boundaries.geom})`)
      .limit(1)
    return row?.name ?? null
  }

  return {
    region,
    packs: rendered.map((pack) => ({ slug: pack.id, eras: resolveEras(region, pack) })),
    puzzles: await buildPuzzles(region, rendered, territoryAt),
    builtDay: dayAt(Date.now()),
  }
}

let built: Promise<Daily | null> | undefined

/**
 * Once per build worker: two hundred static files are cut from the same
 * answer. `next dev` renders per request and reads afresh, so a re-import
 * shows up on refresh.
 */
export function dailyPuzzles(): Promise<Daily | null> {
  if (process.env.NODE_ENV !== 'production') return loadDaily()
  return (built ??= loadDaily())
}
