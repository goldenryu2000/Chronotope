/**
 * Whether what a reader typed names something, and how well.
 *
 * Pure, and without a single regular expression built from the query: the only
 * patterns below are written out, and everything the reader typed is compared
 * as text. The length is capped before any of it, so the worst a pasted essay
 * can do is find nothing.
 */

/** Longer than any name in the content, and short enough to compare freely. */
export const MAX_QUERY = 64

/** Letters that are not a base letter plus a mark, so NFD leaves them alone. */
const SPELLED: Record<string, string> = {
  ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ð: 'd', đ: 'd', þ: 'th', ł: 'l', ı: 'i',
}

/**
 * A name as it is typed on a plain keyboard: `Śaṅkara` and `sankara` are one.
 *
 * Marks, the half-rings of Arabic transliteration and apostrophes vanish;
 * anything else that is not a letter or a digit becomes a space, so
 * `Al-Ghazālī` is two words and can be found by its second.
 */
export function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[ßæœøðđþłı]/g, (letter) => SPELLED[letter])
    .replace(/[\u02b0-\u02ff'’‘`]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Folded text with its words split out, so each keystroke does not redo it. */
export interface Folded {
  text: string
  words: readonly string[]
  /** Without spaces: `alghazali` should find `Al-Ghazali`. */
  joined: string
}

export function prepare(text: string): Folded {
  const folded = fold(text)
  const words = folded ? folded.split(' ') : []
  return { text: folded, words, joined: words.join('') }
}

/** A query, capped and folded. */
export function prepareQuery(input: string): Folded {
  return prepare(input.slice(0, MAX_QUERY))
}

/** Below this a query matches the middle of nearly everything. */
const MIN_INSIDE = 3

/**
 * How well a name answers a query as typed. 0 is not at all.
 *
 * In the order a reader would rank them: the name itself, a name with this as a
 * whole word (`marx` is Karl Marx before it is Marxism), a name that starts
 * this way, a later word that does, every word starting some word
 * in any order (`rushd ibn`), and last the letters found inside one.
 */
export function literalScore(query: Folded, name: Folded): number {
  if (!query.text || !name.text) return 0
  if (name.text === query.text) return 100
  if (` ${name.text} `.includes(` ${query.text} `)) return 95
  if (name.text.startsWith(query.text)) return 90
  if (query.joined.length >= MIN_INSIDE && name.joined.startsWith(query.joined)) return 85
  if (` ${name.text}`.includes(` ${query.text}`)) return 80
  if (query.words.every((word) => name.words.some((other) => other.startsWith(word)))) return 70
  if (query.joined.length >= MIN_INSIDE && name.joined.includes(query.joined)) return 50
  return 0
}

/** How many slips a word of this length may carry before it is another word. */
function allowance(length: number): number {
  if (length < 4) return 0
  return length < 8 ? 1 : 2
}

/**
 * Edits between two words: insertions, deletions, substitutions, and two
 * neighbours swapped, which is how most typing goes wrong.
 *
 * With `prefix`, the distance to the closest beginning of `to`, so a slip is
 * forgiven while the word is still being typed.
 */
export function editDistance(from: string, to: string, prefix = false): number {
  let before: number[] = []
  let previous = Array.from({ length: to.length + 1 }, (_, j) => j)

  for (let i = 1; i <= from.length; i += 1) {
    const row = [i]
    for (let j = 1; j <= to.length; j += 1) {
      const same = from[i - 1] === to[j - 1]
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1]) {
        row[j] = Math.min(row[j], before[j - 2] + 1)
      }
    }
    before = previous
    previous = row
  }
  return prefix ? Math.min(...previous) : previous[to.length]
}

/** The slips between one typed word and one word of a name, or null for too many. */
function slips(typed: string, word: string): number | null {
  if (word.startsWith(typed)) return 0
  const allowed = allowance(typed.length)
  if (allowed === 0) return null
  // A short word one letter out is usually a different word, so it has to
  // begin right and be whole. A longer one may still be half typed.
  const short = typed.length < 6
  if (short && typed[0] !== word[0]) return null
  const distance = editDistance(typed, word, !short)
  return distance <= allowed ? distance : null
}

/**
 * How well a name answers a misspelt query. 0 is not at all, and the best is
 * always worse than the worst literal match.
 */
export function typoScore(query: Folded, name: Folded): number {
  if (query.words.length === 0) return 0
  let total = 0
  for (const typed of query.words) {
    let best: number | null = null
    for (const word of name.words) {
      const found = slips(typed, word)
      if (found !== null && (best === null || found < best)) best = found
    }
    if (best === null) return 0
    total += best
  }
  return Math.max(1, 40 - total * 5)
}
