'use client'

import { formatYear } from '../lib/year'
import type { TimelineScale } from '../timeline/scale'
import YearField from '../timeline/YearField'
import '../timeline/Timeline.css'

interface Props {
  scale: TimelineScale
  year: number
  onYear: (year: number) => void
  /** Once the time is found it stays found. */
  settled: boolean
  /** The latest year known to be too early, and the earliest known to be too late. */
  after: number | null
  before: number | null
}

/** Positions along the track. A native slider counts in whole steps. */
const TRACK = 1000

const KEYS: Record<string, number> = {
  ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -100, PageUp: 100,
}

/** `year + n`, over the missing year 0. */
function stepYear(year: number, n: number): number {
  const next = year + n
  if (year < 0 && next >= 0) return next + 1
  if (year > 0 && next <= 0) return next - 1
  return next
}

/**
 * The year of a guess.
 *
 * A native range input on the atlas's own scale, so a finger, a mouse and a
 * screen reader all already know how to use it, and the keys do what they do
 * on the atlas's timeline. What the reader has learned is struck off the
 * track, so nobody has to remember that the second guess was too late.
 */
export default function YearSlider({ scale, year, onYear, settled, after, before }: Props) {
  const go = (next: number) => onYear(Math.min(scale.end, Math.max(scale.start, next)) || 1)
  const era = scale.eraAt(year)

  return (
    <div className="daily-year">
      <div className="daily-year__head">
        {settled
          ? <output className="timeline__year daily-year__settled" data-testid="year-readout">{formatYear(year)}</output>
          : <YearField year={year} onCommit={go} onEdit={() => {}} />}
        <span className="daily-year__era">{era.label}</span>
      </div>
      <div className="daily-year__track">
        <span className="daily-year__rail" aria-hidden="true">
          {scale.eras.slice(1).map((one) => (
            <i key={one.id} className="daily-year__tick" style={{ left: `${one.offset * 100}%` }} />
          ))}
          {after !== null && (
            <i className="daily-year__out" style={{ left: 0, width: `${scale.toPosition(after) * 100}%` }} />
          )}
          {before !== null && (
            <i className="daily-year__out" style={{ right: 0, width: `${(1 - scale.toPosition(before)) * 100}%` }} />
          )}
        </span>
        <input
          className="daily-year__input"
          type="range"
          min={0}
          max={TRACK}
          value={Math.round(scale.toPosition(year) * TRACK)}
          disabled={settled}
          aria-label="Year"
          aria-valuetext={`${formatYear(year)}, ${era.label}`}
          onChange={(event) => go(scale.toYear(Number(event.target.value) / TRACK))}
          onKeyDown={(event) => {
            const step = KEYS[event.key]
            if (step === undefined) return
            event.preventDefault()
            go(stepYear(year, step * (event.shiftKey && Math.abs(step) === 1 ? 10 : 1)))
          }}
        />
      </div>
      <div className="daily-year__ends" aria-hidden="true">
        <span>{formatYear(scale.start)}</span>
        <span>{formatYear(scale.end)}</span>
      </div>
    </div>
  )
}
