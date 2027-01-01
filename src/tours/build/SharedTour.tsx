'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Atlas } from '../../atlas/Atlas'
import { atlasHref } from '../../atlas/atlasUrl'
import Curtain from '../../atlas/Curtain'
import type { TourStop } from '../../data/schemas'
import { findPlate, type Plate } from '../../read/kin'
import type { RegionLayer } from '../../read/regionLayers'
import type { RegionPack } from '../../read/regionPacks'
import { loadIndex } from '../../search/loadIndex'
import TourCard, { type StopAddress } from '../TourCard'
import { BUILD_HASH } from './buildHref'
import { readDraft, saveDraft } from './draftStorage'
import type { ReaderTour } from './readerTour'
import { factsFrom, finished, playableStop } from './stops'
import { fragmentFor, readAddress, unpackTour, type LinkProblem } from './tourLink'
import './Builder.css'

interface Props {
  regionSlug: string
  regionUrl: string
  packs: readonly RegionPack[]
  layers: readonly RegionLayer[]
  plates: readonly Plate[]
}

type Problem = LinkProblem | 'nothing' | 'offline'

/** Every way a link can fail to open, and what to do about it. */
const PROBLEMS: Record<Problem, { title: string; text: string }> = {
  missing: {
    title: 'There is no tour here',
    text: 'A tour made by a reader travels inside its link, and this link has none in it.',
  },
  incomplete: {
    title: 'Part of this link is missing',
    text: 'The end of it was cut off, which some chats do to long links. Ask for it again by email or in a document.',
  },
  damaged: {
    title: 'This tour cannot be read',
    text: 'The link has been changed or was copied wrongly. Ask whoever sent it for a new one.',
  },
  newer: {
    title: 'This tour is newer than this page',
    text: 'It was made with a later version of Chronotope. Reload the page and try again.',
  },
  browser: {
    title: 'This browser cannot open the tour',
    text: 'It is too old to unpack the link. A current version of any browser can.',
  },
  nothing: {
    title: 'This tour no longer fits the map',
    text: 'None of its stops match what the atlas holds now, so there is nothing to show.',
  },
  offline: {
    title: 'The tour did not load',
    text: 'The link is fine, but the atlas could not be reached. Reload the page to try again.',
  },
}

interface Opened {
  /** The tour's part of the link, which is its identity here. */
  link: string
  source: ReaderTour
  stops: TourStop[]
  /** Which stop the link asked for, from 1. */
  first: number
  /** How many were left out because the atlas could not show them. */
  missing: number
  /** Whether it is the draft in this browser, being looked at by its writer. */
  mine: boolean
}

/**
 * Following the fragment, which changes without a navigation: another link
 * pasted into the same tab, or Back.
 *
 * An entry the browser made for itself has no state on it. Next reads every
 * entry made from that one as foreign and reloads the page on the way back to
 * it, so a new entry is given the state the page already had.
 */
let pageState: unknown = null
function onHash(changed: () => void): () => void {
  pageState ??= window.history.state
  const listen = () => {
    if (window.history.state === null && pageState !== null) {
      window.history.replaceState(pageState, '', window.location.href)
      window.history.replaceState(null, '', window.location.href)
    }
    changed()
  }
  window.addEventListener('hashchange', listen)
  return () => {
    window.removeEventListener('hashchange', listen)
    pageState = null
  }
}

/** The part of the fragment that says which tour, so moving between stops changes nothing. */
const linkNow = () => readAddress(window.location.hash)?.tour ?? window.location.hash

/**
 * A tour that arrived in a link.
 *
 * The page it is on is the same file for everybody and knows nothing about the
 * tour. The link is unpacked here, held to the rules our own tours are
 * published under, and given to the same player. It always says that a reader
 * wrote it: the address is ours, and the words are not.
 */
export default function SharedTour({ regionSlug, regionUrl, packs, layers, plates }: Props) {
  const link = useSyncExternalStore(onHash, linkNow, () => null)
  const [result, setResult] = useState<Opened | { problem: Problem } | null>(null)

  useEffect(() => {
    if (link === null) return
    let cancelled = false

    const open = async (): Promise<Opened | { problem: Problem }> => {
      const source = await unpackTour(window.location.hash)
      if (typeof source === 'string') return { problem: source }
      const plate = findPlate(plates, regionSlug)
      const index = await loadIndex(regionSlug).catch(() => null)
      if (!index || !plate) return { problem: 'offline' }

      const facts = factsFrom({ id: regionSlug, bbox: plate.bbox }, index, packs, layers)
      const tour = finished(source, facts)
      if (tour.stops.length === 0) return { problem: 'nothing' }
      return {
        link, source: tour,
        stops: tour.stops.map((stop) => playableStop(stop, facts)),
        first: Math.min(readAddress(window.location.hash)?.stop ?? 1, tour.stops.length),
        missing: source.stops.length - tour.stops.length,
        mine: JSON.stringify(finished(readDraft(regionSlug), facts)) === JSON.stringify(tour),
      }
    }

    void open().then((next) => {
      if (cancelled) return
      // A number past the end opens the last stop, and is corrected in place.
      if (!('problem' in next) && readAddress(window.location.hash)?.stop !== next.first) {
        window.history.replaceState(
          window.history.state, '', fragmentFor({ tour: next.link, stop: next.first }))
      }
      setResult(next)
    })
    return () => { cancelled = true }
  }, [link, regionSlug, packs, layers, plates])

  const opened = result && !('problem' in result) ? result : null
  const openedLink = opened?.link
  const address = useMemo<StopAddress>(() => ({
    href: (stop) => fragmentFor({ tour: openedLink ?? '', stop }),
    read: () => {
      const now = readAddress(window.location.hash)
      return now && now.tour === openedLink ? now.stop : null
    },
  }), [openedLink])

  if (!result) return <Curtain />
  if (!opened) {
    const { title, text } = PROBLEMS[(result as { problem: Problem }).problem]
    return (
      <main className="legal">
        <div className="legal__inner">
          <Link className="legal__back" href="/">Chronotope</Link>
          <div role="alert">
            <h1 className="legal__title">{title}</h1>
            <p>{text}</p>
          </div>
          <nav className="not-found__links" aria-label="Where to go instead">
            <Link className="not-found__link not-found__link--primary" href={`/${regionSlug}/tours`}>
              See our guided tours
            </Link>
            {packs[0] && (
              <Link className="not-found__link" href={`/${regionSlug}/${packs[0].slug}`}>Open the atlas</Link>
            )}
          </nav>
        </div>
      </main>
    )
  }

  const start = opened.stops[opened.first - 1]
  const { title } = opened.source

  return (
    <Atlas
      packUrl={packs.find((pack) => pack.slug === start.pack)?.artifactUrl ?? ''}
      regionUrl={regionUrl}
      packs={packs}
      activePack={start.pack}
      regionSlug={regionSlug}
      layers={layers}
      plates={plates}
      writesPackUrl={false}
      initialView={start}
    >
      <TourCard
        key={opened.link}
        tour={{ title, stops: opened.stops }}
        regionSlug={regionSlug}
        address={address}
        stop={opened.first}
        stops={opened.stops.length}
        label={`Written by a reader, not by Chronotope: ${title}`}
        byline={<Byline opened={opened} regionSlug={regionSlug} />}
      />
    </Atlas>
  )
}

/** Whose words these are, on every stop, and the way to start from them. */
function Byline({ opened, regionSlug }: { opened: Opened; regionSlug: string }) {
  const [state, setState] = useState<{ held: number } | 'blocked' | null>(null)
  const { source, mine, missing } = opened
  const [{ pack, year, entityId }] = source.stops
  const builder = atlasHref(regionSlug, pack, { year, entity: entityId ?? undefined }) + BUILD_HASH

  const copy = useCallback(() => {
    if (saveDraft(regionSlug, source)) window.location.assign(builder)
    else setState('blocked')
  }, [regionSlug, source, builder])

  return (
    <>
      <p>
        <strong className="tour__author">Written by a reader, not by Chronotope</strong>
        {mine ? <a className="tour__copy" href={builder}>Keep editing</a> : state === null && (
          <button
            type="button" className="tour__copy"
            onClick={() => {
              const held = readDraft(regionSlug).stops.length
              if (held > 0) setState({ held })
              else copy()
            }}
          >
            Copy and edit
          </button>
        )}
      </p>
      {missing > 0 && (
        <p>
          {missing === 1 ? 'One stop is' : `${missing} stops are`} left out. The atlas has changed
          since and cannot show {missing === 1 ? 'it' : 'them'}.
        </p>
      )}
      {state === 'blocked' && <p role="alert">This browser is not letting us save, so it cannot be copied.</p>}
      {state !== null && state !== 'blocked' && (
        <p role="alert">
          This replaces your own tour of {state.held} {state.held === 1 ? 'stop' : 'stops'}.{' '}
          <button type="button" className="tour__copy" onClick={copy}>Replace it</button>
          <button type="button" className="tour__copy" onClick={() => setState(null)}>Keep mine</button>
        </p>
      )}
    </>
  )
}
