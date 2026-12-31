/**
 * Route segments under `/[region]/` that are not pack slugs.
 *
 * The database holds the same list as a check constraint on `packs.slug`; this
 * is so an importer can say which slug is refused and why, before Postgres
 * says it less helpfully.
 */
export const RESERVED_SLUGS = ['tours'] as const

/**
 * Segments at the top of the site that are pages of their own, so no region
 * may take them. Next would serve the page and the region's atlas would be
 * unreachable under it. `RegionDefinitionSchema` refuses the file.
 */
export const RESERVED_REGION_SLUGS = ['credits', 'daily', 'privacy'] as const

export function isReservedRegionSlug(slug: string): boolean {
  return (RESERVED_REGION_SLUGS as readonly string[]).includes(slug)
}

export function isReservedSlug(slug: string): boolean {
  return (RESERVED_SLUGS as readonly string[]).includes(slug)
}
