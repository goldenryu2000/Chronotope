'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { measureInsets, isSmallScreen } from '../../layout/measure'
import { useLives } from '../../lives/store'
import { formatYear } from '../../lib/year'
import { loadIndex } from '../../search/loadIndex'
import type { RegionLayer } from '../../read/regionLayers'
import type { BBox } from '../../lib/bbox'
import { useAtlas } from '../../state/store'
import { MAX_STOPS, MAX_TEXT, MAX_TITLE, UNTITLED, type StopView } from './readerTour'
import ShareTour from './ShareTour'
import {
  closeEnough, factsFrom, finished, stopFrom, subjectOf, whyNot, type Aim, type Facts, type OnScreen,
} from './stops'
import { followOtherTabs, useDraft, withoutKeys, type DraftStop } from './useDraft'
import './Builder.css'

interface Props {
  region: { id: string; bbox: BBox; minZoom: number; maxZoom: number }
  packs: readonly { slug: string }[]
  layers: readonly RegionLayer[]
  /** What the map is showing, or null while it is between packs. */
  screen: OnScreen | null
  /** Whether a life is being followed, whose journey a stop cannot hold. */
  following: boolean
  /** The place and zoom at a point of the screen. */
  aimAt: (x: number, y: number) => Aim | null
}

/** Where the map is pointed: the middle of what nothing covers, which is where a stop's camera is put back. */
function aimOf(aimAt: Props['aimAt'], behind: boolean): Aim | null {
  // Editing covers a phone's whole map, and the map is still where it was left.
  const { viewport, insets } = measureInsets(behind && isSmallScreen() ? { left: false, right: false } : {})
  return aimAt(
    (viewport.width + insets.left - insets.right) / 2,
    (viewport.height + insets.top - insets.bottom) / 2,
  )
}

/**
 * Where a reader makes a tour, in the column one is read from.
 *
 * It stands beside the map rather than over it, since the map is the material:
 * the reader explores as they always do, and what is on screen becomes a stop
 * when they say so. Two views, the list and one stop's words, so neither has to
 * share the space of a phone.
 */
export default function TourBuilder({ region, packs, layers, screen, following, aimAt }: Props) {
  const { setOpen, rename, add, edit, remove, clear, undo } = useDraft.getState()
  const title = useDraft((state) => state.title)
  const stops = useDraft((state) => state.stops)
  const kept = useDraft((state) => state.kept)
  const before = useDraft((state) => state.before)

  const root = useRef<HTMLElement>(null)
  const [editing, setEditing] = useState<number | null>(null)
  const [said, setSaid] = useState('')
  const open = stops.find((stop) => stop.key === editing) ?? null

  const [facts, setFacts] = useState<Facts | null>(null)
  const [failed, setFailed] = useState(false)
  const load = useCallback(() => {
    loadIndex(region.id).then(
      (index) => setFacts(factsFrom(region, index, packs, layers)), () => setFailed(true),
    )
  }, [region, packs, layers, setFacts, setFailed])
  useEffect(load, [load])
  useEffect(followOtherTabs, [])

  // On opening, and on going between the two views, whose controls replace each other.
  const view = open ? open.key : 'list'
  const left = useRef<number | null>(null)
  useEffect(() => {
    const row = left.current !== null && view === 'list'
      ? root.current?.querySelector<HTMLElement>(`[data-stop="${left.current}"]`) : null
    left.current = view === 'list' ? null : view
    ;(row ?? root.current)?.focus({ preventScroll: true })
    row?.scrollIntoView?.({ block: 'nearest' })
  }, [view])

  const tour = useMemo(
    () => (facts ? finished(withoutKeys({ title, stops }), facts) : null), [facts, title, stops],
  )

  const show = useCallback((stop: DraftStop) => {
    const { pack, year, entityId, camera, layers: lit } = stop
    setEditing(stop.key)
    setSaid('')
    if (facts && whyNot(stop, facts)) return
    // A stop is one year and nobody's journey, as it will be for whoever reads it.
    useLives.getState().leave()
    useAtlas.getState().setComparison(null)
    useAtlas.getState().applyView({ pack, year, entityId, camera, layers: lit })
  }, [facts, setEditing, setSaid])

  const shift = useCallback((stop: DraftStop, by: 1 | -1) => {
    useDraft.getState().move(stop.key, by)
    const { stops: now } = useDraft.getState()
    const place = now.findIndex((entry) => entry.key === stop.key) + 1
    setSaid(`${stop.title || (facts ? subjectOf(stop, facts) : 'The stop')} is stop ${place} of ${now.length}`)
  }, [facts, setSaid])

  const take = (then: (stop: StopView) => void) => {
    const aim = aimOf(aimAt, open !== null)
    if (!facts || !screen || !aim) return
    const stop = stopFrom(screen, aim, facts)
    // Measured as it will be read: a card on the left and the figure's on the right.
    if (!('reason' in stop)) then(closeEnough(stop, facts, region, measureInsets({ left: true, right: true })))
  }

  // The camera has no say in whether there is a stop here, so none is measured for it.
  const here = facts && screen ? stopFrom(screen, { center: [0, 0], zoom: 2 }, facts) : null
  const ready = here && !('reason' in here) ? here : null
  const full = stops.length >= MAX_STOPS
  const why = (() => {
    if (failed && !facts) return 'The list of figures did not load.'
    if (!here) return 'Reading the map'
    if ('reason' in here) return here.reason
    if (full && !open) return `A tour holds ${MAX_STOPS} stops. Remove one to add another.`
    return null
  })()
  const onMap = ready && facts ? `${subjectOf(ready, facts)}, ${formatYear(ready.year)}` : null

  return (
    <section
      ref={root} className="builder" tabIndex={-1} aria-label="Your tour"
      data-editing={open !== null} data-keeps-focus=""
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        // The figure's panel closes on Escape too, and one press puts away one thing.
        event.stopPropagation()
        event.preventDefault()
        if (open) setEditing(null)
        else setOpen(false)
      }}
    >
      <header className="builder__head">
        {open
          ? <button type="button" className="builder__back" onClick={() => setEditing(null)}>All stops</button>
          : <h2 className="builder__title">Your tour</h2>}
        <button type="button" className="builder__close" aria-label="Close your tour" onClick={() => setOpen(false)}>
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      {open ? (
        <div className="builder__body" key={open.key}>
          <p className="builder__note">
            Stop {stops.indexOf(open) + 1} of {stops.length}
            {facts && ` · ${subjectOf(open, facts)}, ${formatYear(open.year)}`}
          </p>
          {facts && whyNot(open, facts) && (
            <p className="builder__warning">{whyNot(open, facts)} It will be left out of the tour.</p>
          )}
          <label className="builder__field">
            <span>Title</span>
            <input
              type="text" maxLength={MAX_TITLE} autoComplete="off" value={open.title}
              placeholder={facts ? subjectOf(open, facts) : ''}
              onChange={(event) => edit(open.key, { title: event.target.value })}
            />
          </label>
          <label className="builder__field">
            <span>Story</span>
            <textarea
              rows={6} maxLength={MAX_TEXT} value={open.text}
              placeholder="What should somebody notice here?"
              onChange={(event) => edit(open.key, { text: event.target.value })}
            />
          </label>
          <p className="builder__count">{MAX_TEXT - open.text.length} characters left</p>
          <div className="builder__row">
            <button
              type="button" className="builder__button" disabled={!ready}
              onClick={() => take((stop) => {
                edit(open.key, stop)
                setSaid(`This stop now shows ${onMap}`)
              })}
            >
              Use the map as it is now
            </button>
            <button
              type="button" className="builder__button"
              onClick={() => {
                remove(open.key)
                setEditing(null)
                setSaid('Stop removed')
              }}
            >
              Remove stop
            </button>
          </div>
          <p className="builder__note">{onMap ? `The map shows ${onMap}.` : why}</p>
        </div>
      ) : (
        <div className="builder__body">
          {stops.length === 0 ? (
            <p className="builder__note">
              Find a moment on the map, add it here, and write a few lines about it. Then send the
              whole tour as one link. Until you do, it stays in this browser.
            </p>
          ) : (
            <>
              <label className="builder__field">
                <span>Name of the tour</span>
                <input
                  type="text" maxLength={MAX_TITLE} autoComplete="off" value={title}
                  placeholder={UNTITLED} onChange={(event) => rename(event.target.value)}
                />
              </label>
              <StopList stops={stops} facts={facts} onOpen={show} onMove={shift} />
              <button
                type="button" className="builder__link"
                onClick={() => {
                  clear()
                  setSaid('Tour deleted')
                }}
              >
                Delete this tour
              </button>
            </>
          )}
        </div>
      )}

      <footer className="builder__foot" data-empty={open !== null && kept && !said && !before}>
        {!kept && (
          <p className="builder__warning">
            This browser is not letting us save. Share the tour before you close the page, or it is lost.
          </p>
        )}
        <p className="builder__said">
          <span role="status">{said}</span>
          {before && <button type="button" className="builder__link" onClick={() => { undo(); setSaid('Put back') }}>Undo</button>}
        </p>
        {!open && (
          <>
            <p className="builder__note" id="builder-here">
              {why ?? `On the map: ${onMap}`}
              {following && !why && '. A stop shows where they stand, not the journey.'}
              {failed && !facts && (
                <button type="button" className="builder__link" onClick={() => { setFailed(false); load() }}>Try again</button>
              )}
            </p>
            <div className="builder__row">
              <button
                type="button" className="builder__button builder__button--primary"
                disabled={!ready || full} aria-describedby="builder-here"
                onClick={() => take((stop) => {
                  add({ ...stop, title: '', text: '' })
                  setSaid(`Added as stop ${stops.length + 1}`)
                })}
              >
                Add stop
              </button>
              {tour && tour.stops.length > 0 && <ShareTour region={region.id} tour={tour} />}
            </div>
          </>
        )}
      </footer>
    </section>
  )
}

interface ListProps {
  stops: readonly DraftStop[]
  facts: Facts | null
  onOpen: (stop: DraftStop) => void
  onMove: (stop: DraftStop, by: 1 | -1) => void
}

/** Apart from the rest, which is drawn again with every year the timeline passes. */
const StopList = memo(function StopList({ stops, facts, onOpen, onMove }: ListProps) {
  const list = useRef<HTMLOListElement>(null)
  /** What was pressed, since moving a row takes the focus off the button in it. */
  const pressed = useRef<{ key: number; by: 1 | -1 } | null>(null)
  useEffect(() => {
    if (!pressed.current) return
    const { key, by } = pressed.current
    pressed.current = null
    const button = list.current?.querySelector<HTMLElement>(`[data-key="${key}"] [data-by="${by}"]`)
    button?.focus({ preventScroll: true })
    button?.scrollIntoView?.({ block: 'nearest' })
  }, [stops])

  return (
    <ol className="builder__list" ref={list}>
      {stops.map((stop, position) => {
        const subject = facts ? subjectOf(stop, facts) : ''
        const name = stop.title || subject || `Stop ${position + 1}`
        const wrong = facts && whyNot(stop, facts)
        return (
          <li key={stop.key} className="builder__stop" data-key={stop.key}>
            <button
              type="button" className="builder__open" data-stop={stop.key}
              aria-label={`Edit stop ${position + 1}: ${name}`} onClick={() => onOpen(stop)}
            >
              <span className="builder__number" aria-hidden="true">{position + 1}</span>
              <span className="builder__name">{name}</span>
              <span className="builder__detail">
                {wrong ? 'No longer on the map, left out'
                  : `${formatYear(stop.year)} · ${stop.text.trim() ? stop.text.trim().slice(0, 60) : 'No story yet'}`}
              </span>
            </button>
            {([-1, 1] as const).map((by) => {
              const stuck = position + by < 0 || position + by >= stops.length
              return (
                <button
                  key={by} type="button" className="builder__move" data-by={by}
                  // Not `disabled`, which would drop the focus of whoever just moved a stop to the end.
                  aria-disabled={stuck}
                  aria-label={`Move ${name} ${by < 0 ? 'earlier' : 'later'}`}
                  onClick={() => {
                    if (stuck) return
                    pressed.current = { key: stop.key, by }
                    onMove(stop, by)
                  }}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                    <path
                      d={by < 0 ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} fill="none"
                      stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
                    />
                  </svg>
                </button>
              )
            })}
          </li>
        )
      })}
    </ol>
  )
})
