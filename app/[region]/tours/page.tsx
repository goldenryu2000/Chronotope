import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { isSlug } from '@/src/data/schemas'
import { openGraph } from '@/src/lib/site'
import { packsOnRegion, regionTitle, tourIndexPages, toursOnRegion } from '@/src/read/site'
import { BUILD_HASH } from '@/src/tours/build/buildHref'
import './tours.css'

/**
 * Rendered at build, all of them, and never again until the next deploy. An
 * address the build did not list is a 404 that costs no query. See
 * `src/read/site.ts` for why production does not read Postgres.
 */
export const dynamicParams = false

export async function generateStaticParams() {
  return tourIndexPages()
}

export async function generateMetadata(
  props: PageProps<'/[region]/tours'>,
): Promise<Metadata> {
  const { region } = await props.params
  const row = await regionTitle(region)
  if (!row) return {}
  const title = `Guided tours · ${row.title}`
  const description = `Walks through ${inProse(row.title)}, one stop at a time.`
  const url = `/${region}/tours`
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: openGraph({ title, description, url }),
  }
}

/**
 * A region's title as it reads mid-sentence.
 *
 * Titles are headings, and "World" is a common noun: in a sentence it wants
 * its article, where "India" wants nothing. This is grammar about one word,
 * not a region picked out by slug.
 */
function inProse(title: string): string {
  return title === 'World' ? 'the world' : title
}

export default async function Page(props: PageProps<'/[region]/tours'>) {
  const { region } = await props.params
  if (!isSlug(region)) notFound()
  const [row, tours, packs] = await Promise.all([
    regionTitle(region), toursOnRegion(region), packsOnRegion(region),
  ])
  if (!row) notFound()

  return (
    <main className="tours-index">
      <header className="tours-index__header">
        <Link className="tours-index__back" href="/">Chronotope</Link>
        <h1 className="tours-index__title">Guided tours</h1>
        <p className="tours-index__lede">
          Each one is a route through {inProse(row.title)}, read a stop at a time. The map moves with
          the narration, and you can leave at any point and keep the map where it stands.
        </p>
      </header>

      {tours.length === 0 ? (
        <p className="tours-index__empty">
          No tours have been published on this region yet.
        </p>
      ) : (
        <ul className="tours-index__list">
          {tours.map((tour) => (
            <li key={tour.slug} className="tours-index__item">
              <Link className="tours-index__link" href={`/${region}/tours/${tour.slug}`}>
                <h2 className="tours-index__name">{tour.title}</h2>
                <p className="tours-index__subtitle">{tour.subtitle}</p>
                <p className="tours-index__description">{tour.description}</p>
                <p className="tours-index__meta">
                  {tour.stops} stops · about {tour.estimatedMinutes} minutes
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {packs[0] && (
        <section className="tours-index__own">
          <h2 className="tours-index__name">Build your own</h2>
          <p>
            Pick the stops on the map, write a few lines for each, and send the whole tour as one
            link. There is no account, and what you write is never sent to us.
          </p>
          <Link className="tours-index__build" href={`/${region}/${packs[0].slug}${BUILD_HASH}`}>
            Start a tour
          </Link>
        </section>
      )}
    </main>
  )
}
