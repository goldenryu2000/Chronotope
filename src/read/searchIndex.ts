import { sql } from 'drizzle-orm'
import { db } from '../db/client'
import { SearchIndexSchema, type SearchIndex } from '../data/schemas'
import { fold } from '../search/match'
import { toursOnRegion } from './currentTour'
import { packsOnRegion } from './regionPacks'

/** Two decimals is about a kilometre, and all a camera needs to know. */
const COORDINATE_DECIMALS = 2

/**
 * The other name a figure is looked up by, from the article they link to.
 *
 * The atlas prints Ibn Sīnā and Ibn Rushd; plenty of readers know them only as
 * Avicenna and Averroes, and Wikipedia's article titles are exactly that list,
 * already in the data and already checked. Dropped when it says nothing new:
 * the same letters without their marks, or the name with "(mythology)" after it.
 */
export function otherName(name: string, wikipedia: string): string | undefined {
  let title: string
  try {
    title = decodeURIComponent(new URL(wikipedia).pathname.split('/wiki/')[1] ?? '')
  } catch {
    return undefined
  }
  title = title.replaceAll('_', ' ').replace(/ \([^()]*\)$/, '').trim()
  const folded = fold(title)
  return folded && !` ${fold(name)} `.includes(` ${folded} `) ? title.slice(0, 200) : undefined
}

/**
 * Everything on a region that a reader might look up by name.
 *
 * Read from the same rows, under the same conditions, as the pages it leads
 * to: published packs laid over the region (`packsOnRegion`), figures inside
 * its edges, published tours, published layers whose geometry reaches it. So
 * nothing can be found here that the atlas would then fail to open.
 *
 * Runs at build only. See `app/[region]/search.json/route.ts`.
 */
export async function searchIndex(regionSlug: string): Promise<SearchIndex> {
  const [published, tours, layers, figures, traditions] = await Promise.all([
    packsOnRegion(regionSlug),
    toursOnRegion(regionSlug),
    db.execute(sql`
      select l.slug,
             greatest(ST_XMin(ST_Extent(f.geom)), ST_XMin(r.bbox)) as west,
             greatest(ST_YMin(ST_Extent(f.geom)), ST_YMin(r.bbox)) as south,
             least(ST_XMax(ST_Extent(f.geom)), ST_XMax(r.bbox)) as east,
             least(ST_YMax(ST_Extent(f.geom)), ST_YMax(r.bbox)) as north
      from layers l
      join layer_features f on f.layer_id = l.id
      join regions r on f.geom && r.bbox
      where r.slug = ${regionSlug}
        and l.current_artifact_key is not null
        and l.status = 'published'
      group by l.slug, r.bbox
      order by l.slug
    `) as unknown as Promise<{ slug: string; west: number; south: number; east: number; north: number }[]>,
    db.execute(sql`
      select p.slug as pack, e.slug, e.name, e.wikipedia, e.place, e.fuzzy,
             lower(e.span) as start, upper(e.span) - 1 as end,
             ST_X(e.point) as lng, ST_Y(e.point) as lat,
             array(
               select t.slug from entity_traditions et
               join traditions t on t.id = et.tradition_id
               where et.entity_id = e.id order by t.slug
             ) as traditions
      from entities e
      join packs p on p.id = e.pack_id
      join regions r on e.point && r.bbox
      where r.slug = ${regionSlug}
      order by e.slug
    `) as unknown as Promise<{
      pack: string; slug: string; name: string; wikipedia: string; place: string; fuzzy: boolean
      start: number; end: number; lng: number; lat: number; traditions: string[]
    }[]>,
    db.execute(sql`
      select p.slug as pack, p.active_offset,
             greatest(lower(p.range), lower(r.range)) as start,
             least(upper(p.range), upper(r.range)) - 1 as end,
             t.slug, t.label, t.region_label
      from traditions t
      join packs p on p.id = t.pack_id
      cross join regions r
      where r.slug = ${regionSlug}
      order by t.slug
    `) as unknown as Promise<{
      pack: string; active_offset: number; start: number; end: number
      slug: string; label: string; region_label: string
    }[]>,
  ])

  const round = (value: number) => Number(value.toFixed(COORDINATE_DECIMALS))

  const index = {
    packs: published.map((pack) => {
      const here = figures.filter((row) => row.pack === pack.slug)
      const all = traditions.filter((row) => row.pack === pack.slug)
      // Only traditions somebody on this plate belongs to: any other would be
      // a result that opens onto an empty list.
      const used = all.filter((row) => here.some((figure) => figure.traditions.includes(row.slug)))
      const position = new Map(used.map((row, index) => [row.slug, index]))

      return {
        slug: pack.slug,
        title: pack.title,
        activeOffset: all[0]?.active_offset,
        range: { start: all[0]?.start, end: all[0]?.end },
        traditions: used.map((row) => ({ slug: row.slug, label: row.label, area: row.region_label })),
        figures: here.map((row) => {
          const aka = otherName(row.name, row.wikipedia)
          return {
            slug: row.slug,
            name: row.name,
            ...(aka ? { aka } : {}),
            start: row.start,
            end: row.end,
            ...(row.fuzzy ? { fuzzy: true } : {}),
            lng: round(row.lng),
            lat: round(row.lat),
            place: row.place,
            traditions: row.traditions.flatMap((slug) => position.get(slug) ?? []),
          }
        }),
      }
    }),
    tours: tours.map(({ slug, title, subtitle, stops }) => ({ slug, title, subtitle, stops })),
    layers: layers.map(({ slug, west, south, east, north }) => ({
      slug, extent: [west, south, east, north].map(round),
    })),
  }

  // Parsed here so a document the browser would refuse fails the build instead.
  return SearchIndexSchema.parse(index)
}
