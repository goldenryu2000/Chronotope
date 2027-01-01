'use client'

import { useEffect, useMemo, useRef } from 'react'
import type { ActiveEntity } from '../data/entitySpan'
import { distanceKm } from '../lib/geo'
import { formatYear } from '../lib/year'
import { formatPoint, type GroundPoint } from './point'
import type { GroundSource } from './readGround'
import { ashoreOf, datesOf, sequenceAt, stretchAt, subjectOf, titleOf } from './sequence'
import { useHoldings } from './useHoldings'
import './Ground.css'

/** Near enough to have stood on the same ground, given how loosely places are known. */
const NEAR_KM = 100

/** The nearest of them. A capital can have dozens, and the ground is the subject here. */
const NEAR_COUNT = 5

interface Props {
  source: GroundSource
  at: GroundPoint
  year: number
  /** The other year, when the map is split, and which side each is on. */
  beside: { year: number; moving: string; held: string } | null
  /** The years the timeline can stand in, which a pack may make shorter than the maps. */
  range: { start: number; end: number }
  entities: readonly ActiveEntity[]
  onYear: (year: number) => void
  onSelect: (entity: ActiveEntity) => void
  onClose: () => void
  /** The panel is as big as it will be for this place. */
  onSettled: () => void
}

/** Who held one point, from the first map in the atlas to the last. */
export default function GroundPanel({
  source, at, year, beside, range, entities, onYear, onSelect, onClose, onSettled,
}: Props) {
  const panel = useRef<HTMLElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const { ground, failed, retry } = useHoldings(source, at)

  const stretches = useMemo(
    () => (ground ? sequenceAt(ground.holdings, source.maps) : null), [ground, source.maps],
  )
  const current = stretches ? stretchAt(stretches, year, source.years) : -1
  const other = stretches && beside ? stretchAt(stretches, beside.year, source.years) : -1
  const nothing = stretches?.every((stretch) => stretch.kind === 'blank') ?? false

  const near = useMemo(
    () => entities
      .map((entity) => ({ entity, km: distanceKm(at, entity) }))
      .filter(({ km }) => km <= NEAR_KM)
      .sort((a, b) => a.km - b.km),
    [entities, at],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  useEffect(() => {
    panel.current?.focus({ preventScroll: true })
  }, [at])

  // Opens on the present holder. Scrolled by hand rather than `scrollIntoView`,
  // which would move the page as well. Once per point: after that the list is
  // the reader's to scroll, and a play-through must not pull it about.
  useEffect(() => {
    const box = scroller.current
    const row = box?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!box || !row) return
    const gap = row.getBoundingClientRect().top - box.getBoundingClientRect().top
    box.scrollTop += gap - (box.clientHeight - row.offsetHeight) / 2
  }, [stretches])

  useEffect(() => {
    if (stretches || failed) onSettled()
  }, [stretches, failed, onSettled])

  const first = source.maps[0]
  const last = source.maps.at(-1)

  return (
    <aside
      className="ground" ref={panel} tabIndex={-1} role="dialog" aria-modal="false"
      aria-label={`Who held this ground, ${formatPoint(at)}`}
    >
      <header className="ground__head">
        <div>
          <h2 className="ground__title">Who held this ground</h2>
          <p className="ground__where">{formatPoint(at)}</p>
          {ground?.ashore && (
            <p className="ground__ashore">{ashoreOf(ground.ashore, source.maps.length)}</p>
          )}
        </div>
        <button className="ground__close" type="button" onClick={onClose} aria-label="Close">
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="ground__scroll" ref={scroller}>
        {failed && (
          <p className="ground__note" role="alert">
            The maps of this place did not load.{' '}
            <button type="button" className="ground__link" onClick={retry}>Try again</button>
          </p>
        )}
        {!failed && !stretches && <p className="ground__note" role="status">Reading the maps</p>}

        {nothing && (
          <p className="ground__note">
            None of the {source.maps.length} maps draws any land here, and no shore is close enough to
            answer for it. Their coasts are rough, so a place by the sea can fall outside them.
          </p>
        )}

        {stretches && !nothing && (
          <ol className="ground__list">
            {stretches.map((stretch, index) => {
              const subject = subjectOf(stretch)
              const said = (
                <>
                  <span className="ground__holder">{titleOf(stretch)}</span>
                  <span className="ground__dates">{datesOf(stretch)}</span>
                  {stretch.names.length > 1 && (
                    <span className="ground__detail">drawn over each other</span>
                  )}
                  {subject && <span className="ground__detail">{subject}</span>}
                  {index === current && (
                    <span className="ground__now">
                      {beside ? `${beside.moving}, ${formatYear(year)}` : `The map now, ${formatYear(year)}`}
                    </span>
                  )}
                  {beside && index === other && (
                    <span className="ground__now">{beside.held}, {formatYear(beside.year)}</span>
                  )}
                </>
              )
              // Every map up to the next stretch is this one's, so a timeline
              // that opens in the middle of it can still go to it.
              const until = stretches[index + 1]?.first ?? Infinity
              const target = Math.max(stretch.first, range.start)
              const reachable = target < until && target <= range.end
              return (
                <li key={stretch.first} data-kind={stretch.kind}>
                  {reachable ? (
                    <button
                      type="button" className="ground__row"
                      aria-current={index === current ? 'true' : undefined}
                      onClick={() => onYear(target)}
                    >
                      {said}
                    </button>
                  ) : (
                    <div className="ground__row" aria-current={index === current ? 'true' : undefined}>
                      {said}
                    </div>
                  )}
                </li>
              )
            })}
          </ol>
        )}

        {near.length > 0 && (
          <>
            <h3 className="ground__heading">In this atlas, within {NEAR_KM} km</h3>
            <ul className="ground__near">
              {near.slice(0, NEAR_COUNT).map(({ entity }) => (
                <li key={entity.id}>
                  <button type="button" className="ground__link" onClick={() => onSelect(entity)}>
                    {entity.name}
                  </button>{' '}
                  <span>
                    {entity.fuzzy && 'c. '}{formatYear(entity.start)} to {formatYear(entity.end)}
                  </span>
                </li>
              ))}
            </ul>
            {near.length > NEAR_COUNT && (
              <p className="ground__note">The nearest {NEAR_COUNT} of {near.length}.</p>
            )}
          </>
        )}

        {stretches && !nothing && first !== undefined && last !== undefined && (
          <p className="ground__note">
            Read from {source.maps.length} maps between {formatYear(first)} and {formatYear(last)}. A
            change came at some point between one map and the next; the year is not known here. Names
            are as the source gives them, and frontiers are approximate.
          </p>
        )}
      </div>
    </aside>
  )
}
