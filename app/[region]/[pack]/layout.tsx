import { notFound } from 'next/navigation'
import { isSlug } from '@/src/data/schemas'
import { atlasPages } from '@/src/read/site'

/**
 * Decides whether this region and pack exist, before anything streams.
 *
 * The atlas page's `loading.tsx` opens a Suspense boundary, and Next sends the
 * response headers when streaming begins. A `notFound()` inside that boundary
 * therefore renders the not-found page under a **200**: right pixels, wrong
 * status, invisible to anyone reading it in a browser and wrong for everything
 * else. `loading.js` does not wrap a layout in a parent segment, so the check
 * lives here and the status is settled before the first byte goes out.
 *
 * It asks for the pair rather than the two slugs separately: a pack opens only
 * on a region it is laid over, which is the condition the landing page uses to
 * decide what to link.
 */
export default async function PackLayout({
  children,
  params,
}: LayoutProps<'/[region]/[pack]'>) {
  const { region, pack } = await params
  if (!isSlug(region) || !isSlug(pack)) notFound()

  const found = (await atlasPages()).some((page) => page.region === region && page.pack === pack)
  if (!found) notFound()

  return children
}
