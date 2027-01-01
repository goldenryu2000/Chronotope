'use client'

import type { MapLibreMap } from 'maplibre-gl'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { formatYear } from '../lib/year'
import { sideOf } from './ComparePlate'
import type { Side } from './comparison'

const STEP = 0.02
const LEAP = 0.1

const KEYS: Record<string, number> = {
  ArrowLeft: -STEP,
  ArrowDown: -STEP,
  ArrowRight: STEP,
  ArrowUp: STEP,
  PageDown: -LEAP,
  PageUp: LEAP,
}

/** How far past a focused pin the divider goes, so its dot is clear of the line. */
const PIN_ROOM = 48

const SIDES: readonly Side[] = ['left', 'right']

interface Props {
  host: MapLibreMap
  home: Side
  active: Side
  years: Record<Side, number>
  onTurn: (side: Side) => void
}

/**
 * The line down a split map, with each half's year standing on its own side.
 *
 * The years are buttons, and pressing one is how the timeline is told which
 * half to move. Pressing the half itself does the same, so a reader who never
 * notices the buttons still finds the timeline following what they touched.
 *
 * The position is kept as a share of the width and clamped in CSS
 * (`--split` in compare.css), so a narrowed window or a panel opening on the
 * right moves the line in without anything here having to hear about it.
 */
export default function CompareDivider({ host, home, active, years, onTurn }: Props) {
  const line = useRef<HTMLDivElement>(null)
  /** How far from the line it was taken hold of, so it does not jump to the pointer. */
  const grab = useRef<number | null>(null)
  const [share, setShare] = useState(0.5)

  useLayoutEffect(() => {
    const atlas = line.current?.closest<HTMLElement>('.atlas')
    atlas?.style.setProperty('--split-at', `${share * 100}%`)
  }, [share])
  useLayoutEffect(() => {
    const atlas = line.current?.closest<HTMLElement>('.atlas')
    return () => {
      atlas?.style.removeProperty('--split-at')
    }
  }, [])

  const width = () => window.innerWidth || 1
  /** Where the line is drawn, which the clamp may hold short of `share`. */
  const drawnAt = () => {
    const box = line.current?.getBoundingClientRect()
    return box ? (box.left + box.right) / 2 : width() / 2
  }
  const moveTo = (x: number) => setShare(Math.min(1, Math.max(0, x / width())))

  /*
   * A pin reached by keyboard may be under the other half, focused and unseen.
   * The line steps aside for it, as a page scrolls to whatever takes focus.
   */
  useEffect(() => {
    const marks = host.getCanvasContainer()
    const onFocus = (event: FocusEvent) => {
      const pin = (event.target as Element).closest('.pin, .cluster')
      const at = line.current?.getBoundingClientRect()
      if (!pin?.matches(':focus-visible') || !at) return
      const box = pin.getBoundingClientRect()
      const x = (box.left + box.right) / 2
      const reach = (px: number) => setShare(Math.min(1, Math.max(0, px / window.innerWidth)))
      if (sideOf(pin, home) === 'left') {
        if (x + PIN_ROOM / 2 > at.left) reach(x + PIN_ROOM)
      } else if (x - PIN_ROOM / 2 < at.right) reach(x - PIN_ROOM)
    }
    marks.addEventListener('focusin', onFocus)
    return () => marks.removeEventListener('focusin', onFocus)
  }, [host, home])

  const percent = Math.round(share * 100)

  return (
    <div className="compare">
      {SIDES.map((side) => (
        <button
          key={side}
          type="button"
          className="compare__year"
          data-side={side}
          data-layout="years"
          aria-pressed={side === active}
          aria-label={`${formatYear(years[side])} on the ${side}. ${
            side === active ? 'The timeline moves this side' : 'Move this side with the timeline'
          }`}
          onClick={() => onTurn(side)}
        >
          {formatYear(years[side])}
        </button>
      ))}

      <div
        ref={line}
        className="compare__line"
        data-layout="divider"
        data-active={active}
        role="separator"
        aria-orientation="vertical"
        aria-label="Divider between the two years"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}% ${formatYear(years.left)}, ${100 - percent}% ${formatYear(years.right)}`}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.key === 'Home') setShare(0)
          else if (event.key === 'End') setShare(1)
          else {
            const step = KEYS[event.key]
            if (step === undefined) return
            moveTo(drawnAt() + step * (event.shiftKey ? LEAP / STEP : 1) * width())
          }
          event.preventDefault()
        }}
        onPointerDown={(event) => {
          if (event.button !== 0) return
          grab.current = event.clientX - drawnAt()
          event.currentTarget.setPointerCapture?.(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (grab.current !== null) moveTo(event.clientX - grab.current)
        }}
        onPointerUp={() => {
          grab.current = null
        }}
        onPointerCancel={() => {
          grab.current = null
        }}
      >
        <span className="compare__grip" aria-hidden="true">
          <svg viewBox="0 0 20 20" focusable="false">
            <path d="M7.5 6 3.5 10l4 4M12.5 6l4 4-4 4" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      </div>
    </div>
  )
}
