import type { SearchIndex } from '../data/schemas'
import type { AtlasIndexRegion } from './atlasIndex'
import type { TourIndexRegion, TourSummary, tourOpening } from './currentTour'
import type { Daily } from './dailyPuzzles'
import type { EntityRecord } from './entityRecord'
import type { HeroFrame } from './heroFrames'
import type { Plate } from './kin'
import type { Portrait, TourCover } from './landingPortraits'
import type { RegionLayer } from './regionLayers'
import type { RegionPack } from './regionPacks'

export type TourOpening = NonNullable<Awaited<ReturnType<typeof tourOpening>>>

/**
 * Where artifacts are served from, as the snapshot writes it.
 *
 * The same file builds a laptop, where they are under `/artifacts`, and
 * production, where they are on another domain.
 */
export const ARTIFACTS = '{artifacts}'

/** Everything the pages say, as `scripts/snapshot.ts` writes it to `data/site.json`. */
export interface SiteContent {
  atlases: AtlasIndexRegion[]
  plates: Plate[]
  tourIndex: TourIndexRegion[]
  tourCovers: Record<string, TourCover>
  packs: Record<string, { title: string; subtitle: string; artifactUrl: string | null }>
  regions: Record<string, {
    title: string
    artifactUrl: string | null
    packs: RegionPack[]
    layers: RegionLayer[]
    tours: TourSummary[]
    search: SearchIndex
    portraits: Portrait[]
  }>
  tours: Record<string, {
    region: string
    title: string
    subtitle: string
    description: string
    artifactUrl: string | null
    /** In order, so stop n is at n - 1. */
    stops: TourOpening[]
  }>
  /** By pack, then figure. What a page says does not depend on the plate. */
  figures: Record<string, Record<string, EntityRecord>>
  /** Which figures stand on which plate, by region, then pack. */
  standing: Record<string, Record<string, string[]>>
  /** The landing page's plate, drawn from the first region published. */
  hero: { region: string; span: { first: number; last: number } | null; frames: HeroFrame[] } | null
  daily: Omit<Daily, 'builtDay'> | null
}
