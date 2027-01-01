'use client'

import { useEffect, useState } from 'react'
import { shareOrCopy } from '../../lib/share'
import { BUILD_HASH } from './buildHref'
import type { ReaderTour } from './readerTour'
import { fragmentFor, packTour } from './tourLink'

/** Where messengers start to cut: Discord at 2,000 characters a message, Telegram near 4,100. */
const LONG = 2_000
const VERY_LONG = 4_000

/** How a link's length is put to somebody about to send it, or null while it will fit anywhere. */
export function lengthNote(length: number): string | null {
  if (length <= LONG) return null
  const cutters = length <= VERY_LONG ? 'Discord' : 'Discord and Telegram'
  return `This link is ${length.toLocaleString('en')} characters long. `
    + `Some chats, ${cutters} among them, would cut it short. Email or a document will carry it.`
}

/**
 * The finished tour, to look at or to send. Both are the same link.
 *
 * It is written as the tour changes and not when the button is pressed: some
 * browsers only hand over the clipboard to code that asks at once.
 */
export default function ShareTour({ region, tour }: { region: string; tour: ReaderTour }) {
  const [link, setLink] = useState<{ tour: ReaderTour; path: string } | null>(null)
  const [state, setState] = useState<{ tour: ReaderTour; outcome: 'copied' | 'refused' } | null>(null)

  useEffect(() => {
    let cancelled = false
    void packTour(tour).then((packed) => {
      if (!cancelled) setLink({ tour, path: `/${region}/tours/shared${fragmentFor({ tour: packed, stop: 1 })}` })
    })
    return () => { cancelled = true }
  }, [region, tour])

  const ready = link?.tour === tour ? link.path : null
  const url = ready && `${window.location.origin}${ready}`
  // Said of this tour and not of the one before the last change.
  const outcome = state?.tour === tour ? state.outcome : null
  const note = url && lengthNote(url.length)

  return (
    <>
      <a
        className="builder__button" href={ready ?? undefined}
        // So that Back comes here, with the builder open.
        onClick={() => window.history.replaceState(
          window.history.state, '', window.location.pathname + window.location.search + BUILD_HASH)}
      >
        Preview
      </a>
      <button
        type="button" className="builder__button"
        onClick={async () => {
          if (!url) return
          const result = await shareOrCopy({ url })
          if (result === 'copied' || result === 'refused') setState({ tour, outcome: result })
        }}
      >
        Share
      </button>
      <span className="builder__shared" role="status">
        {outcome === 'copied' && 'Link copied. The whole tour is inside it. '}
        {outcome === 'refused' && 'The browser would not copy it. Here is the link. '}
        {note}
      </span>
      {outcome === 'refused' && url && (
        <textarea
          className="builder__manual" aria-label="The link to your tour, to copy" readOnly rows={2}
          value={url} onFocus={(event) => event.target.select()}
        />
      )}
    </>
  )
}
