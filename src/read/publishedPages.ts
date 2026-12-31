import { asc, eq, sql } from 'drizzle-orm'
import { db } from '../db/client'
import { regions, tourStops, tourVersions, tours } from '../db/schema'
import { publishedAtlases, type AtlasIndexRegion } from './atlasIndex'

/**
 * Every atlas and tour address the build renders.
 *
 * Production answers from these pages alone and never queries Postgres to
 * serve a visitor: the routes set `dynamicParams = false`, so an address not
 * listed here is a 404 decided without a database. That is what keeps the site
 * up when Neon is not, and what stops a stranger spending its compute by
 * asking for addresses that do not exist.
 *
 * The cost is that a publish shows up on the next deploy. `make deploy-data`
 * ends by triggering one.
 */
function flatten(tree: readonly AtlasIndexRegion[]): AtlasIndexRegion[] {
  return tree.flatMap((region) => [region, ...flatten(region.children)])
}

export async function atlasPages(): Promise<{ region: string; pack: string }[]> {
  return flatten(await publishedAtlases()).flatMap((region) =>
    region.packs.map((pack) => ({ region: region.slug, pack: pack.slug })))
}

/** A region with an atlas has a tour index, even one with no tours to list yet. */
export async function tourIndexPages(): Promise<{ region: string }[]> {
  return flatten(await publishedAtlases()).map((region) => ({ region: region.slug }))
}

/** `/<tour>` and `/<tour>/<n>` for every stop: the player writes the second into the address bar. */
export async function tourPages(): Promise<{ region: string; tour: string; stop: string[] }[]> {
  const rows = await db
    .select({ region: regions.slug, tour: tours.slug, stops: sql<number[]>`array_agg(${tourStops.ordinal} order by ${tourStops.ordinal})` })
    .from(tours)
    .innerJoin(regions, eq(tours.regionId, regions.id))
    .innerJoin(tourVersions, eq(tours.currentVersionId, tourVersions.id))
    .innerJoin(tourStops, eq(tourStops.tourId, tours.id))
    .groupBy(regions.slug, tours.slug)
    .orderBy(asc(regions.slug), asc(tours.slug))

  return rows.flatMap(({ region, tour, stops }) => [
    { region, tour, stop: [] },
    ...stops.map((ordinal) => ({ region, tour, stop: [String(ordinal)] })),
  ])
}
