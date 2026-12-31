import type { Nearness } from './score'
import './Dial.css'

/**
 * How near a guess came, as a dial filling up.
 *
 * Drawn rather than typed. The characters in a shared result (see `words.ts`)
 * come from whatever font a system falls back to, and side by side they are
 * often different sizes. Always beside words that say the same thing.
 */
export default function Dial({ near }: { near: Nearness }) {
  return <i className="dial" data-near={near} aria-hidden="true" />
}
