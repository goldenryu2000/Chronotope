import { lifeUrl } from './journey'
import { LifeSchema, type Life } from './schema'

/** Many times the longest of them. Past this something else has answered. */
const MAX_CHARACTERS = 200_000

const loaded = new Map<string, Promise<Life>>()

/**
 * One figure's journey, fetched the first time anyone follows it and kept for
 * as long as the page lives. A failure is forgotten, so asking again retries.
 */
export function loadLife(region: string, pack: string, entity: string): Promise<Life> {
  const url = lifeUrl(region, pack, entity)
  const known = loaded.get(url)
  if (known) return known

  const request = (async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const text = await response.text()
    if (text.length > MAX_CHARACTERS) throw new Error('the journey is too large')
    const life = LifeSchema.parse(JSON.parse(text))
    if (life.pack !== pack || life.entity !== entity) throw new Error('the journey is someone else’s')
    return life
  })()

  loaded.set(url, request)
  request.catch(() => loaded.delete(url))
  return request
}
