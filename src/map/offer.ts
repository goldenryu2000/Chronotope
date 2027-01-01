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

export interface Share {
  id: string
  /** How much of the view this plate fills, from `viewportShare`. */
  share: number
}

/**
 * The one plate on offer, or null.
 *
 * One at a time: two captions over neighbouring or overlapping plates ask the
 * reader to choose between doors while they are looking at a map. The plate
 * filling more of the view wins, and the one already offered keeps its place on
 * a tie, so two plates that both cover the whole screen do not take turns.
 */
export function offered(shares: readonly Share[], current: string | null, approached: boolean): string | null {
  if (!approached) return null
  const held = shares.find((each) => each.id === current && each.share > INVITE_HIDE)
  let best = held ?? null
  for (const each of shares) {
    if (each.share >= INVITE_SHOW && each.share > (best?.share ?? 0)) best = each
  }
  return best?.id ?? null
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
