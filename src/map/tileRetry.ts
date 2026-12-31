import type { AddProtocolAction } from 'maplibre-gl'

/**
 * Asks for a tile a second time before calling it lost.
 *
 * Chromium keeps the byte ranges of a tile archive in one cache entry, and a
 * range it already holds, asked for again alongside the range next to it, can
 * come back as a good answer with nothing in it. That happens to anyone whose
 * map returns to a place it has been, which is what stepping through a
 * journey does, and MapLibre reports it as borders that would not load. Asked
 * for again on its own, the same range arrives whole.
 *
 * Once only: an archive that is really missing should still say so.
 */
export function retryOnce(load: AddProtocolAction): AddProtocolAction {
  return async (request, controller) => {
    try {
      return await load(request, controller)
    } catch (error) {
      if (controller.signal.aborted) throw error
      return load(request, controller)
    }
  }
}
