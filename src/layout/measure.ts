import type { Side } from '../compare/comparison'
import { halve, insetsFor, type Insets, type Rect, type Viewport } from './safeArea'

/**
 * The DOM half of the layout system: reads the regions `Atlas.tsx` tags with
 * `data-layout` and hands `safeArea.ts` their rectangles.
 *
 * - `top`: the home link, the title and switcher, the chrome cluster.
 * - `left` / `right`: the columns. Each is a fixed-size slot that is only
 *   counted while it holds something, so an empty column gives the map back.
 * - `bottom`: the dock. Its children, not the dock, since the dock is a
 *   full-width rail and its flanks are map.
 * - `divider`: the line down a split map, tagged with the half in use. What is
 *   framed for one half has to land on its own side of it.
 */

export interface Occupancy {
  /**
   * Whether to count a column regardless of what it holds right now.
   *
   * A camera move that selects someone starts before the panel it opens has
   * rendered; measured naively it would frame for a map with no panel.
   */
  left?: boolean
  right?: boolean
  /**
   * Which half of a split map to measure. The one the timeline is moving when
   * not said, and `null` for the whole map as if there were no divider.
   */
  half?: Side | null
}

function box(element: Element): Rect | null {
  const r = element.getBoundingClientRect()
  return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null
}

function column(side: 'left' | 'right', forced: boolean | undefined): Rect | null {
  const slot = document.querySelector(`[data-layout="${side}"]`)
  if (!slot) return null
  const held = slot.childElementCount > 0 && getComputedStyle(slot).visibility !== 'hidden'
  if (!(forced ?? held)) return null
  if (slot.getBoundingClientRect().width < window.innerWidth * SHEET_SHARE) return box(slot)

  // Empty, a sheet has no height yet; its limit is what it may grow to.
  const r = slot.getBoundingClientRect()
  const limit = Number.parseFloat(getComputedStyle(slot).maxHeight)
  const height = r.height > 0 || !Number.isFinite(limit) ? r.height : limit
  return { left: r.left, top: r.bottom - height, right: r.right, bottom: r.bottom }
}

/**
 * How much of the screen's width makes a column a sheet.
 *
 * On a phone the columns stand on the dock instead of beside the map
 * (Atlas.css), so what one takes from the map is height. Counted as a side it
 * reserved the whole width and none of the height it covers, and every figure
 * a view opened landed underneath it.
 */
const SHEET_SHARE = 0.75

const isSheet = (rect: Rect | null) =>
  rect !== null && rect.right - rect.left >= window.innerWidth * SHEET_SHARE

export function measureInsets(occupancy: Occupancy = {}): { viewport: Viewport; insets: Insets } {
  const viewport = { width: window.innerWidth, height: window.innerHeight }
  const present = (rects: (Rect | null)[]) => rects.filter((r): r is Rect => r !== null)

  const left = column('left', occupancy.left)
  const right = column('right', occupancy.right)

  const whole = insetsFor(viewport, {
    top: present([...document.querySelectorAll('[data-layout="top"]')].map(box)),
    left: isSheet(left) ? null : left,
    right: isSheet(right) ? null : right,
    bottom: present([
      ...[...document.querySelectorAll('[data-layout="bottom"] > *')].map(box),
      ...[left, right].filter(isSheet),
    ]),
  })

  const divider = document.querySelector<HTMLElement>('[data-layout="divider"]')
  const half = occupancy.half === undefined ? divider?.dataset.active : occupancy.half
  if (!divider || (half !== 'left' && half !== 'right')) return { viewport, insets: whole }

  const line = divider.getBoundingClientRect()
  return { viewport, insets: halve(whole, viewport, half, (line.left + line.right) / 2) }
}
