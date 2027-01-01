'use client'

import { useEffect, useMemo, useState } from 'react'
import { type Tour, TourSchema } from '../data/schemas'
import TourCard, { type StopAddress } from './TourCard'
import './Tours.css'

interface Props {
  /** The tour's published artifact, resolved on the server. */
  tourUrl: string
  slug: string
  regionSlug: string
  /** Which stop the route named, 1-based. */
  stop: number
  /** How many there are, known on the server before the artifact lands. */
  stops: number
}

/** One of our own tours: a published artifact, with a real route for every stop. */
export default function TourPlayer({ tourUrl, slug, regionSlug, stop, stops }: Props) {
  const [tour, setTour] = useState<Tour | null>(null)
  const [error, setError] = useState<string | null>(null)

  // The tour, fetched once. Its artifact is immutable and content-hashed, so
  // the browser cache makes a reload of the same stop free.
  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        const response = await fetch(tourUrl)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const parsed = TourSchema.parse(await response.json())
        if (!cancelled) setTour(parsed)
      } catch (cause) {
        if (!cancelled) setError((cause as Error).message)
      }
    })()

    return () => { cancelled = true }
  }, [tourUrl])

  const address = useMemo<StopAddress>(() => ({
    href: (ordinal) => `/${regionSlug}/tours/${slug}/${ordinal}`,
    read: () => {
      const value = Number(window.location.pathname.split('/').pop())
      return Number.isInteger(value) && value > 0 ? value : null
    },
  }), [regionSlug, slug])

  if (error) {
    return (
      <div className="tour" role="status">
        <p className="tour__error">Could not open this tour: {error}</p>
      </div>
    )
  }

  return (
    <TourCard
      tour={tour}
      regionSlug={regionSlug}
      address={address}
      stop={stop}
      stops={stops}
      label={`Guided tour: ${tour?.title}`}
    />
  )
}
