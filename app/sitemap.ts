import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/src/lib/site'
import { publishedAtlases, type AtlasIndexRegion } from '@/src/read/atlasIndex'
import { publishedTours } from '@/src/read/currentTour'
import { entityPages } from '@/src/read/entityPages'

/** Written at build, from the same rows and at the same moment as the pages it lists. */
export const dynamic = 'force-static'

/** A region and every plate drawn inside it, flattened. */
function allRegions(regions: AtlasIndexRegion[]): AtlasIndexRegion[] {
  return regions.flatMap((region) => [region, ...allRegions(region.children)])
}

/**
 * Every page worth a crawler's visit, from the same queries that decide what
 * the site links to.
 *
 * An entity is listed only under an atlas that is published on its region,
 * because the pack layout 404s the rest. The landing page and the switcher
 * offer exactly those atlases, so nothing listed here is a dead end.
 */
async function pages(): Promise<MetadataRoute.Sitemap> {
  const [atlases, tours, entities] = await Promise.all([
    publishedAtlases(),
    publishedTours(),
    entityPages(),
  ])

  const regions = allRegions(atlases)
  const atlasPaths = new Set(
    regions.flatMap((region) => region.packs.map((pack) => `/${region.slug}/${pack.slug}`)),
  )

  const paths = [
    ...atlasPaths,
    ...tours.flatMap((region) => [
      `/${region.slug}/tours`,
      ...region.tours.map((tour) => `/${region.slug}/tours/${tour.slug}`),
    ]),
    ...entities
      .filter((page) => atlasPaths.has(`/${page.region}/${page.pack}`))
      .map((page) => `/${page.region}/${page.pack}/${page.entity}`),
  ]

  return paths.map((path) => ({ url: `${SITE_URL}${path}` }))
}

/**
 * No fallback when the database is away: the pages in the same build need it
 * too, so the build is already failing and the last deploy stays up.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  return [{ url: `${SITE_URL}/` }, { url: `${SITE_URL}/daily` }, ...(await pages())]
}
