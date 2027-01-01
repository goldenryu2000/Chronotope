'use client'

import { useEffect, useRef } from 'react'
import { useDraft } from './useDraft'
import './Builder.css'

/**
 * The way into the builder, in the chrome beside the tours it is a way to make.
 *
 * A glyph and nothing more until there is a draft, when it says how many stops
 * that holds. Focus comes back here when the builder is put away.
 */
export default function BuildButton({ showing, onToggle }: { showing: boolean; onToggle: () => void }) {
  const count = useDraft((state) => state.stops.length)
  const open = useDraft((state) => state.open)
  const button = useRef<HTMLButtonElement>(null)

  const was = useRef(open)
  useEffect(() => {
    if (was.current && !open) button.current?.focus({ preventScroll: true })
    was.current = open
  }, [open])

  const name = count > 0 ? `Your tour, ${count} ${count === 1 ? 'stop' : 'stops'}` : 'Build your own tour'
  return (
    <button
      ref={button} type="button" className="build-button"
      aria-expanded={showing} aria-label={name} title={name} onClick={onToggle}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <path
          d="M2.5 13.2c3.4.4 1.6-3.8 4.6-4.2M10 2.8l3.2 3.2-4.6 4.6-3.4.2.2-3.4z"
          fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"
        />
      </svg>
      {count > 0 && <span className="build-button__count" aria-hidden="true">{count}</span>}
    </button>
  )
}
