import { z } from 'zod'
import { MAX_STOPS, MAX_TITLE, ReaderStopSchema, type ReaderTour } from './readerTour'

/**
 * The tour a reader is writing, kept in their browser and nowhere else.
 *
 * One for each atlas, since a tour belongs to the map it was made on. The
 * version is in the key, as the daily puzzle's is: a later shape starts a new
 * entry and leaves this one alone.
 */
export const draftKey = (region: string) => `chronotope:tour:1:${region}`

/** Far more than a full tour needs, and little enough to parse at once. */
const MAX_CHARS = 200_000

export const EMPTY: ReaderTour = { title: '', stops: [] }

/** Each stop is judged alone, so one bad entry costs one stop and not the tour. */
export function readDraft(region: string): ReaderTour {
  try {
    const text = localStorage.getItem(draftKey(region))
    if (!text || text.length > MAX_CHARS) return EMPTY
    const raw = z.object({ title: z.unknown(), stops: z.array(z.unknown()) }).parse(JSON.parse(text))
    const title = z.string().max(MAX_TITLE).safeParse(raw.title)
    return {
      title: title.success ? title.data : '',
      stops: raw.stops.slice(0, MAX_STOPS).flatMap((value) => {
        const stop = ReaderStopSchema.safeParse(value)
        return stop.success ? [stop.data] : []
      }),
    }
  } catch {
    // Blocked, or not ours. Either way there is no tour to carry on with.
    return EMPTY
  }
}

/** False when the browser would not keep it, which the builder has to say. */
export function saveDraft(region: string, tour: ReaderTour): boolean {
  try {
    if (tour.title === '' && tour.stops.length === 0) localStorage.removeItem(draftKey(region))
    else localStorage.setItem(draftKey(region), JSON.stringify(tour))
    return true
  } catch {
    return false
  }
}
