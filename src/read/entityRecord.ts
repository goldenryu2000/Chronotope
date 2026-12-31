import { and, asc, eq, sql } from 'drizzle-orm'
import { isSlug } from '../data/schemas'
import { db } from '../db/client'
import { entities, entityTraditions, packs, regions, traditions } from '../db/schema'

/** A figure as their own page prints them. */
export interface EntityRecord {
  name: string
  place: string
  /** Inclusive first year, per the year rules in src/lib/year.ts. */
  start: number
  /** Inclusive last year — one less than the stored range's exclusive end. */
  end: number
  fuzzy: boolean
  blurb: string
  ideas: string[]
  wikipedia: string
  image: { file: string; credit: string; licence: string; source: string } | null
  /** What the span means for this pack: "lived", "attested". Not this file's business to guess. */
  spanLabel: string
  packTitle: string
  packSlug: string
  traditions: string[]
}

/**
 * Everything a figure's page says, or null when the figure is not on the
 * plate. Read once by `scripts/snapshot.ts`; the page reads the snapshot.
 */
export async function entityRecord(
  region: string,
  pack: string,
  entity: string,
): Promise<EntityRecord | null> {
  if (![region, pack, entity].every(isSlug)) return null
  // The atlas route 404s on an unknown region; a URL like
  // /nonsense/philosophy/laozi should not render here either.
  const [regionRow] = await db
    .select({ id: regions.id, bbox: regions.bbox })
    .from(regions)
    .where(eq(regions.slug, region))
    .limit(1)
  if (!regionRow) return null

  const [row] = await db
    .select({
      id: entities.id,
      name: entities.name,
      place: entities.place,
      span: entities.span,
      fuzzy: entities.fuzzy,
      blurb: entities.blurb,
      ideas: entities.ideas,
      wikipedia: entities.wikipedia,
      image: entities.image,
      spanLabel: packs.spanLabel,
      packTitle: packs.title,
    })
    .from(entities)
    .innerJoin(packs, eq(entities.packId, packs.id))
    // On the plate, not merely in the pack. The back link goes to
    // `/<region>/<pack>`, and a regional atlas draws only the figures inside
    // its own edges -- so `/india/philosophy/socrates` would be a page whose
    // one way out is a map with no pin for the person it is about. Same
    // predicate the atlas filters with and `generateStaticParams` enumerates.
    .where(and(
      eq(packs.slug, pack),
      eq(entities.slug, entity),
      sql`${entities.point} && (select bbox from ${regions} where slug = ${region})`,
    ))
    .limit(1)
  if (!row) return null

  const traditionRows = await db
    .select({ label: traditions.label })
    .from(entityTraditions)
    .innerJoin(traditions, eq(entityTraditions.traditionId, traditions.id))
    .where(eq(entityTraditions.entityId, row.id))
    .orderBy(asc(traditions.label))

  return {
    name: row.name,
    place: row.place,
    // int4range is [lo, hi) — the last inclusive year is hi - 1. Reporting
    // `row.span[1]` as-is here would render Laozi's death a year late.
    start: row.span[0],
    end: row.span[1] - 1,
    fuzzy: row.fuzzy,
    blurb: row.blurb,
    ideas: row.ideas,
    wikipedia: row.wikipedia,
    image: row.image,
    spanLabel: row.spanLabel,
    packTitle: row.packTitle,
    packSlug: pack,
    traditions: traditionRows.map((t) => t.label),
  }
}
