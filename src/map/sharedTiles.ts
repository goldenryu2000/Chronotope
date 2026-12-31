import type { AddProtocolAction, GetResourceResponse } from 'maplibre-gl'

interface Flight {
  answer: Promise<GetResourceResponse<unknown>>
  controller: AbortController
  waiting: number
}

const aborted = () => new DOMException('The tile is no longer wanted', 'AbortError')

/**
 * One request per tile, however many maps are waiting for it.
 *
 * A split map is two maps on one archive under one camera, so they ask for the
 * same bytes in the same instant, and drop the same bytes in the same instant
 * when the camera moves on. Left to themselves that is not merely two requests:
 * when one of two identical range requests is aborted, Chromium can fail the
 * other, and a tile that was wanted comes back as "Failed to fetch".
 *
 * So the second to ask joins the first, and the request is only aborted once
 * nobody is waiting. With one map on the page this changes nothing.
 */
export function sharedTiles(load: AddProtocolAction): AddProtocolAction {
  const flights = new Map<string, Flight>()

  return async (request, { signal }) => {
    if (signal.aborted) throw aborted()

    const key = `${request.type ?? ''} ${request.url}`
    let flight = flights.get(key)
    if (!flight) {
      const controller = new AbortController()
      const started: Flight = {
        answer: load(request, controller).finally(() => {
          if (flights.get(key) === started) flights.delete(key)
        }),
        controller,
        waiting: 0,
      }
      flight = started
      flights.set(key, started)
    }

    const joined = flight
    joined.waiting += 1
    let leave = () => {}
    try {
      const answer = await Promise.race([
        joined.answer,
        new Promise<never>((_, reject) => {
          leave = () => reject(aborted())
          signal.addEventListener('abort', leave, { once: true })
        }),
      ])
      // A copy each: MapLibre hands the bytes to its worker, which empties the
      // buffer it was given, and the other map would be left holding nothing.
      const { data } = answer
      return { ...answer, data: data instanceof Uint8Array ? data.slice() : data }
    } finally {
      signal.removeEventListener('abort', leave)
      joined.waiting -= 1
      if (joined.waiting === 0 && signal.aborted) {
        if (flights.get(key) === joined) flights.delete(key)
        joined.answer.catch(() => {})
        joined.controller.abort()
      }
    }
  }
}
