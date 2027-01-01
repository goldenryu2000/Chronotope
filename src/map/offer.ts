import type { Rect } from '../layout/safeArea'
import { INVITE_HIDE, INVITE_SHOW } from '../lib/bbox'

/**
 * Which plate a map offers, and where the caption for it goes.
 *
 * The arithmetic half of `invitation.ts`, kept apart from MapLibre so it can be
 * tested. Both questions arrived with the second plate inside one map. With a
 * single small one, "is it on screen enough" was the whole of the first
 * question and "the middle" was a good enough answer to the second.
 */

/**
 * How far past its opening zoom a map must be before it offers anything.
 *
 * Share of the screen cannot stand in for this. A plate the size of a continent
 * is a quarter of a phone's screen before the reader has touched anything, and
 * an offer that is there on arrival is a label on the map, which is what the
 * caption was designed not to be. Under half a level is one short pinch.
 */
export const APPROACH = 0.4

/**
 * How far behind the plate filling most of the view another may be and still
 * be the one the reader is going to. Where plates overlap, a view closing in on
 * one town cuts first one of them short and then the other.
 */
export const LEAD = 0.3

/**
 * The depth, in world widths, that the plate on offer is credited with, so a
 * small pan along the line between two does not swap them back and forth.
 */
export const KEEP = 0.01

export interface Share {
  id: string
  /** How much of the view this plate fills, from `viewportShare`. */
  share: number
  /** How far inside it the middle of the view stands, from `roomAround`. */
  room: number
}

/**
 * The one plate on offer, or null.
 *
 * One at a time: two captions over neighbouring or overlapping plates ask the
 * reader to choose between doors while they are looking at a map. Of the plates
 * filling about as much of the view as any does, it is the one the middle of
 * the view stands deepest inside. Share alone settled it until two plates
 * overlapped over ground with people in it: close in both fill the screen, and
 * further out the wider one won, so Athens was offered whichever plate reached
 * further into the Sahara.
 */
export function offered(shares: readonly Share[], current: string | null, approached: boolean): string | null {
  if (!approached) return null
  const most = Math.max(0, ...shares.map(({ share }) => share))
  const held = shares.some(({ id, share }) => id === current && share > INVITE_HIDE)
  if (most < INVITE_SHOW && !held) return null

  let best: string | null = null
  let deepest = -Infinity
  for (const { id, share, room } of shares) {
    if (share <= INVITE_HIDE || share < most - LEAD) continue
    const depth = room + (id === current ? KEEP : 0)
    if (depth > deepest) {
      best = id
      deepest = depth
    }
  }
  return best
}

export interface Point { x: number; y: number }
export interface Size { width: number; height: number }

/** Between places tried, in pixels. Finer than any mark, so a gap is not stepped over. */
const STEP = 24

function around(centre: Point, size: Size): Rect {
  return {
    left: centre.x - size.width / 2,
    right: centre.x + size.width / 2,
    top: centre.y - size.height / 2,
    bottom: centre.y + size.height / 2,
  }
}

/** How much of a rectangle the marks cover, counting a stack of them as often as it is deep. */
function covered(rect: Rect, marks: readonly Rect[]): number {
  let sum = 0
  for (const mark of marks) {
    const width = Math.min(rect.right, mark.right) - Math.max(rect.left, mark.left)
    const height = Math.min(rect.bottom, mark.bottom) - Math.max(rect.top, mark.top)
    if (width > 0 && height > 0) sum += width * height
  }
  return sum
}

/**
 * Where a caption can be read: the middle of an area, or the nearest place to
 * it that no pin and no name stands on.
 *
 * On a crowded plate the middle is where the figures are, and their marks are
 * drawn over the caption. Where nowhere is clear it takes the least covered
 * place. A caption already somewhere clear stays there, so a small pan does not
 * move it under the reader's pointer.
 */
export function placeCaption(area: Rect, size: Size, marks: readonly Rect[], current?: Point): Point {
  const middle = { x: (area.left + area.right) / 2, y: (area.top + area.bottom) / 2 }
  // How far the centre may travel; nothing, in an area the caption overfills.
  const reachX = Math.max(0, (area.right - area.left - size.width) / 2)
  const reachY = Math.max(0, (area.bottom - area.top - size.height) / 2)

  if (
    current
    && Math.abs(current.x - middle.x) <= reachX && Math.abs(current.y - middle.y) <= reachY
    && covered(around(current, size), marks) === 0
  ) return current

  let best = middle
  let least = covered(around(middle, size), marks)
  let nearest = 0
  const across = Math.floor(reachX / STEP)
  const down = Math.floor(reachY / STEP)
  for (let i = -across; i <= across; i++) {
    for (let j = -down; j <= down; j++) {
      const at = { x: middle.x + i * STEP, y: middle.y + j * STEP }
      const over = covered(around(at, size), marks)
      const away = Math.hypot(i, j)
      if (over < least || (over === least && away < nearest)) {
        best = at
        least = over
        nearest = away
      }
    }
  }
  return best
}
