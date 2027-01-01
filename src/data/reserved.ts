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

/**
 * Segments under `/[region]/tours/` that are pages of their own. `shared` opens
 * a tour a reader wrote, which travels in the link and not in the database.
 * `TourSchema` refuses the file.
 */
export const RESERVED_TOUR_SLUGS = ['shared'] as const

export function isReservedTourSlug(slug: string): boolean {
  return (RESERVED_TOUR_SLUGS as readonly string[]).includes(slug)
}

export function isReservedRegionSlug(slug: string): boolean {
  return (RESERVED_REGION_SLUGS as readonly string[]).includes(slug)
}

export function isReservedSlug(slug: string): boolean {
  return (RESERVED_SLUGS as readonly string[]).includes(slug)
}
