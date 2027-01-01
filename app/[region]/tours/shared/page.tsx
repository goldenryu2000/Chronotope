import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { openGraph } from '@/src/lib/site'
import {
  currentArtifactUrl, layersOnRegion, packsOnRegion, plateTree, regionTitle, tourIndexPages,
} from '@/src/read/site'
import SharedTour from '@/src/tours/build/SharedTour'
import '../../../legal.css'
import '../../../not-found.css'

/**
 * Where a tour a reader wrote is opened. One file for each region, the same for
 * every tour: the tour is in the part of the link after the `#`, which no
 * browser sends. See `src/tours/build/tourLink.ts`.
 */
export const dynamicParams = false

export async function generateStaticParams() {
  return tourIndexPages()
}

/**
 * About the page and never about the tour, which the server has not seen. A
 * preview in a chat must not put a stranger's title under our name, and a
 * search engine has nothing to find here.
 */
export async function generateMetadata(
  props: PageProps<'/[region]/tours/shared'>,
): Promise<Metadata> {
  const { region } = await props.params
  const row = await regionTitle(region)
  if (!row) return {}
  const title = `A tour made by a reader · ${row.title}`
  const description = 'Somebody picked these stops and wrote the words. The map and the figures are Chronotope’s.'
  return {
    title,
    description,
    robots: { index: false },
    openGraph: openGraph({ title, description }),
  }
}

export default async function Page(props: PageProps<'/[region]/tours/shared'>) {
  const { region } = await props.params
  const [regionUrl, packs, layers, plates] = await Promise.all([
    currentArtifactUrl('regions', region), packsOnRegion(region), layersOnRegion(region), plateTree(),
  ])
  if (!regionUrl || packs.length === 0) notFound()

  return <SharedTour regionSlug={region} regionUrl={regionUrl} packs={packs} layers={layers} plates={plates} />
}
