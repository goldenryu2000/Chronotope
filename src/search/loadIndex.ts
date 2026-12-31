import { SearchIndexSchema, type SearchIndex } from '../data/schemas'

/** Many times the real document. Past this something else has answered. */
const MAX_CHARACTERS = 4_000_000

const loaded = new Map<string, Promise<SearchIndex>>()

/**
 * A region's search index, fetched the first time anyone searches it.
 *
 * Kept for as long as the page lives, so opening search again costs nothing. A
 * failure is forgotten, so opening it again retries.
 */
export function loadIndex(region: string): Promise<SearchIndex> {
  const known = loaded.get(region)
  if (known) return known

  const request = (async () => {
    const response = await fetch(`/${region}/search.json`, { signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const text = await response.text()
    if (text.length > MAX_CHARACTERS) throw new Error('search index is too large')
    return SearchIndexSchema.parse(JSON.parse(text))
  })()

  loaded.set(region, request)
  request.catch(() => loaded.delete(region))
  return request
}
