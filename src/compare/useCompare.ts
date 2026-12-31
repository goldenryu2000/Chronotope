'use client'

import type { MapLibreMap } from 'maplibre-gl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { atlasQuery, readAtlasLink } from '../atlas/atlasUrl'
import type { Region } from '../data/schemas'
import { formatYear } from '../lib/year'
import { useAtlas } from '../state/store'
import { useGround } from '../territory/store'
import {
  nearestDifference, otherSide, sameBorders, turnTo, yearOn, type Side,
} from './comparison'
import { groundInView, suggestYear } from './suggest'

const NO_CHANGES: readonly number[] = []

interface Options {
  region: Region | null
  /** The years the timeline offers for the pack on screen. */
  range: { start: number; end: number } | null
  /** The reader's own map, once it can be asked what it holds. */
  map: MapLibreMap | null
}

/**
 * Whether Escape is already somebody else's: a field being typed in, an open
 * figure or list, an open menu. Each of those closes first, and the split goes
 * on the next press.
 */
function escapeIsTaken(target: EventTarget | null): boolean {
  if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]')) return true
  return document.querySelector(
    '.atlas [role="dialog"], .atlas [role="listbox"], [data-layout="top"] [aria-expanded="true"]',
  ) !== null
}

/** Entering, leaving and reading a split map. The state itself is in the store. */
export function useCompare({ region, range, map }: Options) {
  const year = useAtlas((state) => state.year)
  const stored = useAtlas((state) => state.comparison)
  const setComparison = useAtlas((state) => state.setComparison)
  const setYear = useAtlas((state) => state.setYear)

  /** The second map, once it has something to show. */
  const [beside, setBeside] = useState<MapLibreMap | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const showBeside = useCallback((shown: MapLibreMap | null) => {
    setBeside(shown)
    const state = useAtlas.getState()
    if (!shown || !state.comparison) return
    const { active, held } = state.comparison
    setAnnouncement(
      `The map is split: ${formatYear(state.year)} on the ${active}, ` +
      `${formatYear(held)} on the ${otherSide(active)}. The timeline moves the ${active} side.`,
    )
  }, [])

  const clampYear = useCallback(
    (value: number) => (range ? Math.min(range.end, Math.max(range.start, value)) : value),
    [range],
  )

  // Clamped where it is read, so an address or a pack with a shorter history
  // can never put a half outside the timeline that is supposed to move it.
  const comparison = useMemo(
    () => (stored && range ? { ...stored, held: clampYear(stored.held) } : null),
    [stored, range, clampYear],
  )

  /** Whether this visit added the history entry the split stands on. */
  const pushed = useRef(false)

  const enter = useCallback(() => {
    if (!region || !range) return
    const state = useAtlas.getState()
    const proposed = suggestYear({
      year: state.year,
      changes: region.borderChanges ?? NO_CHANGES,
      years: region.borderYears,
      range,
      ground: map ? groundInView(map) : null,
    })
    // Earlier on the left, so the pair reads the way the timeline does.
    const home: Side = proposed >= state.year ? 'left' : 'right'

    // Settle the entry being left, then stand on a new one: Back undoes the split.
    const { entity, at } = readAtlasLink(window.location.search)
    const path = window.location.pathname
    window.history.replaceState(
      window.history.state, '', path + atlasQuery({ year: state.year, entity, at }),
    )
    window.history.pushState({ compare: true }, '', path + atlasQuery({
      year: Math.min(state.year, proposed), beside: Math.max(state.year, proposed), entity, at,
    }))
    pushed.current = true

    // The timeline takes the new half: the reader's own year is the fixed end
    // of the comparison until they say otherwise.
    setComparison({ home, active: otherSide(home), held: state.year }, proposed)
  }, [region, range, map, setComparison])

  /** Back to one map, at the year the reader's own half was showing. */
  const leave = useCallback(() => {
    const state = useAtlas.getState()
    if (!state.comparison) return
    setComparison(null, clampYear(yearOn(state.comparison.home, state.comparison, state.year)))
    setAnnouncement('')
    // Off the entry that was added on the way in, so Back does not have to be
    // pressed twice to leave the atlas.
    if (pushed.current && window.history.state?.compare) {
      // The entry behind may name a place closed since, or not the one open now.
      // Leaving the split is not a wish to go back to it.
      const { at } = useGround.getState()
      window.addEventListener('popstate', () => {
        const ground = useGround.getState()
        if (at) ground.stand(at)
        else ground.leave()
      }, { once: true })
      window.history.back()
    }
    pushed.current = false
  }, [setComparison, clampYear])

  const turn = useCallback((side: Side) => {
    const state = useAtlas.getState()
    if (!state.comparison || state.comparison.active === side) return
    const next = turnTo(side, state.comparison, state.year)
    setComparison(next.comparison, clampYear(next.year))
    setAnnouncement(`The timeline moves the ${side} side.`)
  }, [setComparison, clampYear])

  // Back takes the split away and Forward puts it back, years and all.
  useEffect(() => {
    const onPopState = () => {
      const link = readAtlasLink(window.location.search)
      const state = useAtlas.getState()
      if (link.beside !== undefined) {
        setComparison(
          { home: 'left', active: 'left', held: link.beside }, clampYear(link.year ?? state.year),
        )
      } else if (state.comparison) {
        const home = yearOn(state.comparison.home, state.comparison, state.year)
        setComparison(null, clampYear(link.year ?? home))
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [setComparison, clampYear])

  const comparing = comparison !== null
  useEffect(() => {
    if (!comparing) return
    // Capture, so this looks before the panel or a list has closed itself.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !escapeIsTaken(event.target)) leave()
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [comparing, leave])

  const years = useMemo(
    () => (comparison
      ? { left: yearOn('left', comparison, year), right: yearOn('right', comparison, year) }
      : null),
    [comparison, year],
  )

  const changes = region?.borderChanges ?? NO_CHANGES
  const same = years !== null && sameBorders(years.left, years.right, changes, region?.borderYears)
  const offer = same && comparison && range
    ? nearestDifference(year, comparison.held, changes, range)
    : null

  return {
    comparison, years, beside, showBeside, enter, leave, turn, same, offer, announcement,
    goTo: setYear,
  }
}
