import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Atlas } from '@/src/atlas/Atlas'
import { isSlug } from '@/src/data/schemas'
import { livesOnRegion } from '@/src/read/lives'
import { openGraph } from '@/src/lib/site'
import {
  atlasPages, currentArtifactUrl, layersOnRegion, packsOnRegion, packTitles, plateTree, regionTitle,
} from '@/src/read/site'

/**
 * Rendered at build, all of them, and never again until the next deploy. An
 * address the build did not list is a 404 that costs no query. See
 * `src/read/site.ts` for why production does not read Postgres.
 */
export const dynamicParams = false

export async function generateStaticParams() {
  return atlasPages()
}

/**
 * The region's and the pack's own words for themselves, for the tab title.
 *
 * Not from the published artifact, which would mean fetching and parsing a
 * whole pack to recover two strings.
 */
async function loadTitles(region: string, pack: string) {
  const [regionRow, packRow] = await Promise.all([regionTitle(region), packTitles(pack)])
  return regionRow && packRow ? { region: regionRow, pack: packRow } : null
}

export async function generateMetadata(
  props: PageProps<'/[region]/[pack]'>,
): Promise<Metadata> {
  const { region, pack } = await props.params
  const titles = await loadTitles(region, pack)
  // The page 404s in this case; the root layout's default title covers it.
  if (!titles) return {}

  const title = `${titles.pack.title} · ${titles.region.title}`
  const url = `/${region}/${pack}`
  return {
    // The layout supplies the " · Chronotope" suffix via `title.template`.
    title,
    description: titles.pack.subtitle,
    alternates: { canonical: url },
    openGraph: openGraph({ title, description: titles.pack.subtitle, url }),
  }
}

export default async function Page(props: PageProps<'/[region]/[pack]'>) {
  const { region, pack } = await props.params
  if (!isSlug(region) || !isSlug(pack)) notFound()

  // `region` is just a slug here — 'world' gets no special treatment. A
  // region is a row in the regions table like any other; only its content
  // (bbox, eras) makes it the whole world.
  // Everything the island needs to know is handed to it, so the browser asks
  // for artifacts and nothing else.
  const [regionUrl, packUrl, siblings, regionLayers, plates, lives] = await Promise.all([
    currentArtifactUrl('regions', region),
    currentArtifactUrl('packs', pack),
    packsOnRegion(region),
    layersOnRegion(region),
    plateTree(),
    livesOnRegion(region),
  ])

  // A version pointer can outlive the object it points at during a bad
  // deploy. Rendering a blank map in that case would hide the failure;
  // 404ing surfaces it.
  if (!regionUrl || !packUrl) notFound()

  return (
    <Atlas
      packUrl={packUrl}
      regionUrl={regionUrl}
      packs={siblings}
      activePack={pack}
      regionSlug={region}
      layers={regionLayers}
      plates={plates}
      lives={lives.map(({ pack, entity, stages }) => ({ pack, entity, stages }))}
    />
  )
}
