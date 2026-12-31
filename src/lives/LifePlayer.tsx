'use client'

import { useEffect, useRef, useState } from 'react'
import { useAtlas } from '../state/store'
import { formatYear } from '../lib/year'
import { atStage, CERTAINTY_LABEL, CERTAINTY_MEANING, formatDates, legIsSure } from './journey'
import { stageYear, type Life } from './schema'
import Sources from './Sources'
import { useLives, type Following } from './store'
import './Lives.css'

/** How long a stage holds while playing. Long enough to read the longest of them. */
const PLAY_MS = 11_000

interface Props {
  name: string
  following: Following
  /** Null until the document arrives. */
  life: Life | null
  failed: boolean
  onRetry: () => void
  onClose: () => void
}

/** Things with their own use for the arrow keys. The map pans with them when it has the focus. */
const OWNS_ARROWS =
  'input, textarea, select, [contenteditable], [role="slider"], [role="radio"], [role="listbox"], [role^="menu"], .maplibregl-canvas'

/**
 * The card a journey is read from.
 *
 * It takes the place of the figure's panel rather than sitting beside it. It
 * is the same person told another way, a phone has room for one of the two,
 * and it leaves the left column to search, which can then be used on the way.
 */
export default function LifePlayer({ name, following, life, failed, onRetry, onClose }: Props) {
  const root = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const year = useAtlas((state) => state.year)
  const follow = useLives((state) => state.follow)
  const [playing, setPlaying] = useState(false)

  const total = life?.stages.length ?? 0
  const index = Math.min(following.stage, Math.max(1, total)) - 1
  const stage = life?.stages[index] ?? null
  const isLast = index >= total - 1
  const away = stage !== null && !atStage(stage, year)
  // Moving the timeline by hand takes over from it, as it should.
  const running = playing && !away && !isLast

  const goTo = (next: number, keepPlaying = false) => {
    if (!life || next < 0 || next >= total) return
    if (!keepPlaying) setPlaying(false)
    follow({ pack: following.pack, entity: following.entity, stage: next + 1 })
  }

  // Through a ref, so the timer and the keys always act on the stage showing.
  const latest = useRef({ goTo, onClose, index })
  useEffect(() => {
    latest.current = { goTo, onClose, index }
  })

  useEffect(() => {
    if (!running) return
    const timer = setTimeout(() => latest.current.goTo(latest.current.index + 1, true), PLAY_MS)
    return () => clearTimeout(timer)
  }, [running, index])

  useEffect(() => {
    root.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [index])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        latest.current.onClose()
        return
      }
      // Alt and an arrow is the browser's own Back.
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.target instanceof Element && event.target.closest(OWNS_ARROWS)) return
      if (event.key === 'ArrowRight') latest.current.goTo(latest.current.index + 1)
      if (event.key === 'ArrowLeft') latest.current.goTo(latest.current.index - 1)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const legUnsure = life && stage && index > 0 && !legIsSure(life.stages[index - 1], stage)

  return (
    <section className="life" ref={root} tabIndex={-1} aria-label={`The life of ${name}, stage by stage`}>
      <header className="life__head">
        <p className="life__who">
          <span className="life__name">{name}</span>
          {stage && <span className="life__count">Stage {index + 1} of {total}</span>}
        </p>
        <button type="button" className="life__close" onClick={onClose} aria-label={`Stop following, back to ${name}`}>
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      {life && (
        <div className="life__steps" role="group" aria-label="Stages">
          {life.stages.map((entry, position) => (
            <button
              // By position: a life may come back to the same place, and the list never reorders.
              key={position}
              type="button"
              className="life__step"
              data-passed={position < index}
              data-sure={entry.certainty === 'attested'}
              aria-current={position === index ? 'step' : undefined}
              aria-label={`Stage ${position + 1}: ${entry.place}, ${formatDates(entry)}`}
              title={`${entry.place}, ${formatDates(entry)}`}
              onClick={() => goTo(position)}
            />
          ))}
        </div>
      )}

      <div className="life__body" ref={body}>
        {failed && (
          <p className="life__text" role="alert">
            This journey did not load.{' '}
            <button type="button" className="life__link" onClick={onRetry}>Try again</button>
          </p>
        )}
        {!failed && !stage && <p className="life__text" role="status">Opening the journey</p>}

        {life && stage && (
          <>
            {/* Outside the live region below, or a year being dragged past
                would be read out over and over. */}
            {away && (
              <p className="life__away">
                The map has moved to {formatYear(year)}.{' '}
                <button type="button" className="life__link" onClick={() => goTo(index)}>
                  Back to {formatYear(stageYear(stage))}
                </button>
              </p>
            )}
            <div aria-live="polite">
              {stage.gap && <p className="life__gap">{stage.gap}</p>}
              <h2 className="life__place">{stage.place}</h2>
              <p className="life__when">
                {formatDates(stage)}
                {stage.today && <span className="life__today">{stage.today}</span>}
              </p>
              <p className="life__certainty" data-sure={stage.certainty === 'attested'}>
                <strong>{CERTAINTY_LABEL[stage.certainty]}.</strong>
                {/* Only a doubt needs explaining every time it comes up. */}
                {stage.certainty !== 'attested' && ` ${CERTAINTY_MEANING[stage.certainty]}`}
              </p>
              <p className="life__text">{stage.text}</p>
              {stage.dateNote && <p className="life__note">{stage.dateNote}</p>}
              {index === 0 && <p className="life__note life__note--whole">{life.note}</p>}
              {index === 1 && (
                <p className="life__note">Lines join one stage to the next. They are not the roads taken.</p>
              )}
              {legUnsure && (
                <p className="life__note">
                  <span className="life__dots" aria-hidden="true" />
                  The line here is dotted because one end of it is not certain.
                </p>
              )}
            </div>
            <Sources stage={stage} />
          </>
        )}
      </div>

      {life && (
        <footer className="life__controls">
          <button
            type="button"
            className="life__button"
            disabled={isLast}
            aria-pressed={running}
            onClick={() => {
              // Playing from somewhere else in time starts by coming back.
              if (away) goTo(index)
              setPlaying(!running)
            }}
          >
            {running ? 'Pause' : 'Play'}
          </button>
          <button type="button" className="life__button" disabled={index === 0} onClick={() => goTo(index - 1)}>
            Back
          </button>
          {isLast ? (
            <button type="button" className="life__button life__button--primary" onClick={onClose}>
              Finish
            </button>
          ) : (
            <button type="button" className="life__button life__button--primary" onClick={() => goTo(index + 1)}>
              Next stage
            </button>
          )}
        </footer>
      )}
    </section>
  )
}
