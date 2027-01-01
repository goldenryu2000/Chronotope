import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { openGraph } from '@/src/lib/site'
import { formatYear } from '@/src/lib/year'
import LifeStages from '@/src/lives/LifeStages'
import ImageCredit from '@/src/panel/ImageCredit'
import { lifeOf, livesOnRegion } from '@/src/read/lives'
import { entityPages, entityRecord } from '@/src/read/site'
import './page.css'

/**
 * One page per (region, pack, entity) triple that actually exists. Regions
 * are not hardcoded to "world" — the query walks whatever is in the regions
 * table, so a second region would get its own 300 pages without this file
 * changing.
 *
 * Nothing else renders: see `src/read/site.ts`.
 */
export const dynamicParams = false

export async function generateStaticParams() {
  // Only the triples whose region actually contains the entity; see
  // `entityPages` for why this is not a cross product. The sitemap lists the
  // same set.
  return entityPages()
}

export async function generateMetadata(
  props: PageProps<'/[region]/[pack]/[entity]'>,
): Promise<Metadata> {
  const { region, pack, entity } = await props.params
  const record = await entityRecord(region, pack, entity)
  if (!record) return {}

  const url = `/${region}/${pack}/${entity}`
  return {
    // No suffix here. The root layout's `title.template` appends
    // " · Chronotope", and spelling it out again would double it.
    title: record.name,
    description: record.blurb,
    alternates: { canonical: url },
    openGraph: openGraph({
      title: record.name,
      description: record.blurb,
      url,
      // The depiction when there is one, made absolute by `metadataBase`.
      // Without one, `images` stays unset and the site's own picture applies.
      images: record.image
        ? [{ url: `/images/${record.packSlug}/${record.image.file}`, alt: `Depiction of ${record.name}` }]
        : undefined,
    }),
    // A portrait is square and small. The large card would crop it to a strip.
    ...(record.image ? { twitter: { card: 'summary' } } : {}),
  }
}

export default async function Page(props: PageProps<'/[region]/[pack]/[entity]'>) {
  const { region, pack, entity } = await props.params
  const record = await entityRecord(region, pack, entity)
  if (!record) notFound()

  const life = lifeOf(pack, entity)
  const followable = life !== null
    && (await livesOnRegion(region)).some((offer) => offer.pack === pack && offer.entity === entity)

  const onMap = `/${region}/${pack}?year=${record.start}&entity=${entity}`

  return (
    <main className="entity">
      {/*
        * The way back to the map this came from.
        *
        * This page had none: it is reached by clicking a pin, and once here
        * the only exit was the browser's own button. It names its destination
        * rather than saying "back", because someone who arrived from a search
        * result never saw the map and "back" would not tell them where to.
        */}
      <Link className="entity__back" href={onMap}>
        <span className="entity__back-arrow" aria-hidden="true" />
        {record.packTitle}
      </Link>
      {/* A missing depiction is a warning, not a failure — 158 of 300
          entities have none, and the page has to read fine either way. */}
      {record.image && (
        <figure className="entity__figure">
          {/* A plain <img>, not next/image: a static file served from
              public/ at a size the page fixes in CSS. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="entity__image"
            src={`/images/${record.packSlug}/${record.image.file}`}
            /* Deliberately "depiction of", not a name alone — most of these
               are later artefacts, not likenesses made from life. */
            alt={`Depiction of ${record.name}`}
            width={320}
            height={320}
          />
          <ImageCredit block="entity" image={record.image} />
        </figure>
      )}

      <h1 className="entity__name">{record.name}</h1>

      <p className="entity__dates">
        {record.fuzzy && 'c. '}
        {formatYear(record.start)} – {formatYear(record.end)}
        {/* "lived" for a philosopher, "attested" for a god or a monster — the
            pack says which, this page just prints it. */}
        <span className="entity__span-label">{record.spanLabel}</span>
      </p>

      <p className="entity__place">{record.place}</p>

      {record.traditions.length > 0 && (
        <ul className="entity__traditions">
          {record.traditions.map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
      )}

      <p className="entity__blurb">{record.blurb}</p>

      {record.ideas.length > 0 && (
        <>
          <h2 className="entity__heading">Known for</h2>
          <ul className="entity__ideas">
            {record.ideas.map((idea) => (
              <li key={idea}>{idea}</li>
            ))}
          </ul>
        </>
      )}

      <p className="entity__links">
        <Link className="entity__link" href={onMap}>
          See {record.name} on the map
        </Link>
        <a
          className="entity__link"
          href={record.wikipedia}
          target="_blank"
          rel="noreferrer noopener"
        >
          Read on Wikipedia
        </a>
      </p>

      {life && <LifeStages life={life} region={region} offered={followable} />}

      {record.fuzzy && (
        <p className="entity__note">
          Dates are estimates. A great deal of what this atlas covers is only datable to within a
          century.
        </p>
      )}
      <p className="entity__note">
        <Link href="/credits">Credits</Link>
      </p>
    </main>
  )
}
