import { Protocol } from 'pmtiles'
import { sharedTiles } from './sharedTiles'
import { retryOnce } from './tileRetry'

/**
 * Reads one tile out of a `.pmtiles` archive.
 *
 * What MapLibre is given for its `pmtiles://` scheme, and what `src/territory`
 * asks directly, so the two share the archive's directory and never ask for the
 * same tile twice at once.
 */
export const loadTile = sharedTiles(retryOnce(new Protocol().tile))
