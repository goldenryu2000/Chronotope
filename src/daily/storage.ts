import { z } from 'zod'
import { KEY_PATTERN } from './puzzle'
import { dateOfDay } from './schedule'
import { GUESSES, type Guess } from './score'

/**
 * The reader's own games, kept in their browser and nowhere else.
 *
 * Only what they guessed. Results are worked out from the guesses each time,
 * so a stored game can never claim a score the rules would not give it. The
 * version is in the key: a later shape starts a new one and leaves this alone.
 */
export const STORAGE_KEY = 'chronotope:daily:1'

/** Old games are dropped past this, so the entry cannot grow for ever. */
const KEPT_DAYS = 400

/** Far more than that many games need, and little enough to parse at once. */
const MAX_CHARS = 400_000

const GuessSchema = z.object({
  lng: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
  year: z.number().int().min(-4000).max(2200).refine((year) => year !== 0),
})

const PlayedSchema = z.object({
  /** Whose day it was, since a calendar can shift under an old game. */
  figure: z.string().regex(KEY_PATTERN),
  guesses: z.array(GuessSchema).min(1).max(GUESSES),
  /** Written when the game ends, so other days can be listed without their answers. */
  result: z.enum(['found', 'missed']).optional(),
})

export type Played = z.infer<typeof PlayedSchema>

/** Every game that reads as one. Each is judged alone, so one bad entry costs one day. */
function readAll(): Record<string, Played> {
  try {
    const text = localStorage.getItem(STORAGE_KEY)
    if (!text || text.length > MAX_CHARS) return {}
    const raw: unknown = JSON.parse(text)
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {}
    return Object.fromEntries(Object.entries(raw).flatMap(([date, value]) => {
      const played = PlayedSchema.safeParse(value)
      return /^\d{4}-\d{2}-\d{2}$/.test(date) && played.success ? [[date, played.data]] : []
    }))
  } catch {
    // Blocked, or not JSON. Either way there is no game to resume.
    return {}
  }
}

/** The game stored for a day, if it was about the figure that day now has. */
export function readDay(day: number, figure: string): Played | null {
  const played = readAll()[dateOfDay(day)]
  return played?.figure === figure ? played : null
}

export type DayStatus = 'found' | 'missed' | 'started'

/** How each stored day went, by date, for the list of other days. */
export function readStatuses(): Record<string, DayStatus> {
  return Object.fromEntries(
    Object.entries(readAll()).map(([date, played]) => [date, played.result ?? 'started']),
  )
}

export function saveDay(
  day: number, figure: string, guesses: readonly Guess[], result?: Played['result'],
): void {
  try {
    // Read again rather than remembered: another tab may have played since.
    const all = { ...readAll(), [dateOfDay(day)]: { figure, guesses: [...guesses], result } }
    const kept = Object.keys(all).sort().slice(-KEPT_DAYS).map((date) => [date, all[date]])
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // Blocked or full. The game plays on; it just will not be here tomorrow.
  }
}
