'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react'
import type { Region, SearchIndex } from '../data/schemas'
import { measureInsets } from '../layout/measure'
import { formatYear } from '../lib/year'
import type { RegionLayer } from '../read/regionLayers'
import type { RegionPack } from '../read/regionPacks'
import { useAtlas } from '../state/store'
import { loadIndex } from './loadIndex'
import { MAX_QUERY } from './match'
import {
  buildCatalogue, figureResult, findByName, findYear, RESULT_LIMIT, suggestions, type Result,
} from './results'
import { figureView, layerView, type Standing } from './travel'
import './Search.css'

interface Props {
  region: Region
  /** The years the timeline can be moved through. */
  reach: { start: number; end: number }
  /** What this page can open, and which of them is showing. */
  packs: readonly RegionPack[]
  activePack: string
  layers: readonly RegionLayer[]
  /** The control that opened this, which focus falls back to. */
  button: RefObject<HTMLButtonElement | null>
  onClose: () => void
  /** Whether this column fills again once search is put away. */
  columnStays?: boolean
  /** Going to a tour leaves this page. The router's push, handed in. */
  onLeave: (href: string) => void
}

/**
 * Finding anyone on the plate without knowing their pack or their century.
 *
 * In the left column rather than over the map, for two reasons. The column is
 * already kept clear by `src/layout`, so nothing here covers anything else;
 * and the map stays in view beside it, which is what the reader is searching.
 *
 * Search is not offered during a tour, and the column being the tour's is the
 * lesser reason. Every result moves the map, and a tour's narration is about
 * where its stop put the map: a reader sent from Athens to Kyoto mid-sentence
 * would be left with a card describing somewhere else, and with autoplay on,
 * be dragged back again. Tours stand every other way off the page down for the
 * same reason, and carry their own way out.
 *
 * A choice closes the panel. What the reader asked for is then on the map, and
 * the figure's own panel takes the focus, as it does however it is opened.
 */
export default function SearchPanel({
  region, reach, packs, activePack, layers, button, onClose, columnStays = false, onLeave,
}: Props) {
  const id = useId()
  const root = useRef<HTMLElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  /** Where focus was before, to be given back. */
  const opener = useRef<HTMLElement | null>(null)

  const [index, setIndex] = useState<SearchIndex | null>(null)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  /** A place or a tradition the reader has opened, listing who is in it. */
  const [group, setGroup] = useState<Result | null>(null)
  /** The option the arrow keys are on. -1 is the field itself. */
  const [active, setActive] = useState(-1)
  /*
   * The year when search opened, not a subscription to it. The suggestions are
   * about "now", and a play-through would otherwise reshuffle them every frame
   * under the reader's pointer.
   */
  const [year] = useState(() => useAtlas.getState().year)

  const load = useCallback(() => {
    loadIndex(region.id).then(setIndex, () => setFailed(true))
  }, [region.id])
  useEffect(load, [load])

  useEffect(() => {
    if (opener.current === null && document.activeElement instanceof HTMLElement) {
      opener.current = document.activeElement
    }
    input.current?.focus({ preventScroll: true })
  }, [])

  const close = useCallback((restore: boolean) => {
    if (restore) {
      const from = opener.current
      const back = from?.isConnected && from !== document.body ? from : button.current
      back?.focus({ preventScroll: true })
    }
    onClose()
  }, [button, onClose])

  // Pressing anywhere else puts it away, as the layer menu does. Focus stays
  // with whatever was pressed.
  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-search]')) return
      close(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [close])

  const offered = useMemo(() => new Set(packs.map((pack) => pack.slug)), [packs])
  const catalogue = useMemo(
    () => (index ? buildCatalogue(index, offered, layers) : []),
    [index, offered, layers],
  )
  const starters = useMemo(
    () => (index ? suggestions(index, offered, activePack, year) : []),
    [index, offered, activePack, year],
  )

  const typed = query.trim() !== ''
  const { found, outside } = useMemo(() => {
    const asYear = findYear(query, reach)
    const byName = findByName(catalogue, query)
    return {
      found: asYear.result ? [asYear.result, ...byName] : byName,
      outside: asYear.outside ?? false,
    }
  }, [catalogue, query, reach])

  const members = group?.target.kind === 'group' ? group.target.members.map(figureResult) : null
  const results = members ?? (typed ? found.slice(0, RESULT_LIMIT) : starters)

  const status = (() => {
    if (group) return `${group.title}: ${results.length} figures`
    if (typed && results.length > 0) {
      if (found.length > results.length) return `The closest ${results.length} of ${found.length}`
      return results.length === 1 ? '1 result' : `${results.length} results`
    }
    if (failed) return 'The search list did not load.'
    if (!index) return 'Opening the search list'
    if (outside) return `This atlas runs from ${formatYear(reach.start)} to ${formatYear(reach.end)}.`
    if (typed) return `Nothing on this map is called “${query.trim()}”.`
    return results.length > 0
      ? `On the map in ${formatYear(year)}`
      : 'Try a name, a place, or a year such as 350 BCE.'
  })()

  const move = (next: number) => {
    setActive(next)
    list.current?.children[next]?.scrollIntoView?.({ block: 'nearest' })
  }

  const show = (next: Result | null) => {
    setGroup(next)
    setActive(next || typed ? 0 : -1)
    if (list.current) list.current.scrollTop = 0
    input.current?.focus({ preventScroll: true })
  }

  const choose = (result: Result) => {
    const { target } = result
    if (target.kind === 'group') {
      show(result)
      return
    }

    // Before the view, so a figure's own panel can take the focus from here.
    close(true)

    const atlas = useAtlas.getState()
    // This column usually empties, and the right one fills only for a figure.
    const { viewport, insets } = measureInsets({ left: columnStays, right: target.kind === 'figure' })
    const standing: Standing = {
      region, year: atlas.year, pack: activePack, layers: atlas.activeLayers, viewport, insets,
    }

    if (target.kind === 'figure') atlas.applyView(figureView(target.pack, target.figure, standing))
    if (target.kind === 'layer') {
      const range = index?.packs.find((pack) => pack.slug === activePack)?.range ?? reach
      atlas.applyView(layerView(target.layer, target.extent, range, standing))
    }
    // Only the year: whoever is open stays open if they were there then.
    if (target.kind === 'year') atlas.setYear(target.year)
    if (target.kind === 'tour') onLeave(`/${region.id}/tours/${target.slug}`)
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    // Choosing a candidate in an input method is not choosing a result.
    if (event.nativeEvent.isComposing) return

    if (event.key === 'Escape') {
      event.preventDefault()
      // The figure's panel and the cluster list also close on Escape, and one
      // press should put away one thing.
      event.stopPropagation()
      if (group) show(null)
      else close(true)
      return
    }
    if (event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      input.current?.select()
      return
    }
    if (event.target !== input.current) return

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (results.length === 0) return
      const step = event.key === 'ArrowDown' ? 1 : -1
      const from = active < 0 && step < 0 ? 0 : active
      move((from + step + results.length) % results.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const result = results[active]
      if (result) choose(result)
    }
  }

  const optionId = (position: number) => `${id}-option-${position}`

  return (
    <section
      ref={root}
      className="search"
      role="search"
      aria-label="Search this atlas"
      data-search=""
      onKeyDown={onKeyDown}
    >
      <div className="search__field">
        <input
          ref={input}
          className="search__input"
          type="text"
          role="combobox"
          aria-label="Search this atlas"
          aria-expanded={results.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={results[active] ? optionId(active) : undefined}
          placeholder="A name, a place, a year"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={MAX_QUERY}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setGroup(null)
            setActive(event.target.value.trim() ? 0 : -1)
            if (list.current) list.current.scrollTop = 0
          }}
        />
        <button type="button" className="search__close" onClick={() => close(true)} aria-label="Close search">
          <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      <div className="search__heading">
        {group && (
          <button type="button" className="search__back" onClick={() => show(null)}>
            Back
          </button>
        )}
        {/* Read out as it changes, and on screen for the same reason. */}
        <p className="search__status" role="status">{status}</p>
        {failed && !index && (
          <button
            type="button"
            className="search__back"
            onClick={() => {
              setFailed(false)
              load()
            }}
          >
            Try again
          </button>
        )}
      </div>

      <ul
        ref={list}
        id={`${id}-list`}
        className="search__list"
        role="listbox"
        aria-label={group ? group.title : 'Results'}
        hidden={results.length === 0}
      >
        {results.map((result, position) => (
          <li
            key={result.key}
            id={optionId(position)}
            className="search__option"
            role="option"
            aria-selected={position === active}
            data-kind={result.target.kind}
            // Keeps the caret, and a phone's keyboard, where they are.
            onMouseDown={(event) => event.preventDefault()}
            onPointerMove={() => {
              if (position !== active) setActive(position)
            }}
            onClick={() => choose(result)}
          >
            <span className="search__title">{result.title}</span>
            <span className="search__label">{result.label}</span>
            <span className="search__detail">{result.detail}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
