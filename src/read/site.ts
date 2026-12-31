import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { dayAt } from '../daily/schedule'
import type { SearchIndex } from '../data/schemas'
import type { Daily } from './dailyPuzzles'
import type { EntityPage } from './entityPages'
import type { EntityRecord } from './entityRecord'
import type { TourCover } from './landingPortraits'
import { ARTIFACTS, type SiteContent, type TourOpening } from './siteContent'

/**
 * What every page reads, and the only thing any page reads.
 *
 * The database is a workshop on one machine. `scripts/snapshot.ts` asks it
 * every question the pages have and writes the answers to `data/site.json`,
 * which is committed, so a build needs nothing but the repository: no
 * connection string, no compute hours, nothing that can be asleep or used up.
 * It used to read Neon, and the day its free hours ran out the site could be
 * neither visited nor deployed.
 *
 * It also makes content reviewable. A changed date is a line in a diff, and
 * reverting the commit reverts the site.
 *
 * The functions keep the names and shapes of the queries that filled them.
 * Those live beside this file and are for the snapshot alone: nothing under
 * `app/` may import them, and `site.test.ts` holds that.
 */
const FILE = join(process.cwd(), 'data', 'site.json')

let held: { modified: number; content: SiteContent } | undefined

function site(): SiteContent {
  // Read again when it changes, so `next dev` follows `make snapshot`.
  const modified = statSync(FILE).mtimeMs
  if (held?.modified === modified) return held.content

  const base = process.env.NEXT_PUBLIC_ARTIFACT_BASE_URL
  if (!base) throw new Error('NEXT_PUBLIC_ARTIFACT_BASE_URL is not set')
  const text = readFileSync(FILE, 'utf8').replaceAll(`"${ARTIFACTS}/`, `"${base}/`)
  held = { modified, content: JSON.parse(text) as SiteContent }
  return held.content
}

/** Own keys only: these names come from addresses, and `constructor` is not a region. */
function at<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined
}

export const publishedAtlases = async () => site().atlases
export const plateTree = async () => site().plates
export const publishedTours = async () => site().tourIndex
export const tourCovers = async () => new Map<string, TourCover>(Object.entries(site().tourCovers))

export async function regionTitle(region: string): Promise<{ title: string } | null> {
  return at(site().regions, region) ?? null
}
export async function packTitles(pack: string): Promise<{ title: string; subtitle: string } | null> {
  return at(site().packs, pack) ?? null
}
export async function tourTitles(tour: string) {
  return at(site().tours, tour) ?? null
}

export async function currentArtifactUrl(kind: 'packs' | 'regions', slug: string): Promise<string | null> {
  return at<{ artifactUrl: string | null }>(site()[kind], slug)?.artifactUrl ?? null
}
export async function currentTourUrl(tour: string): Promise<string | null> {
  return at(site().tours, tour)?.artifactUrl ?? null
}
export async function tourOpening(tour: string, ordinal: number): Promise<TourOpening | null> {
  return at(site().tours, tour)?.stops[ordinal - 1] ?? null
}

export const packsOnRegion = async (region: string) => at(site().regions, region)?.packs ?? []
export const layersOnRegion = async (region: string) => at(site().regions, region)?.layers ?? []
export const toursOnRegion = async (region: string) => at(site().regions, region)?.tours ?? []
export const freePortraits = async (region: string) => at(site().regions, region)?.portraits ?? []

export async function searchIndex(region: string): Promise<SearchIndex> {
  const found = at(site().regions, region)
  if (!found) throw new Error(`no region ${region} in data/site.json`)
  return found.search
}

export async function heroFrames(region: string) {
  const { hero } = site()
  return hero?.region === region ? hero.frames : []
}
export async function borderSpan(region: string) {
  const { hero } = site()
  return hero?.region === region ? hero.span : null
}

export async function entityRecord(region: string, pack: string, entity: string): Promise<EntityRecord | null> {
  const standing = at(at(site().standing, region) ?? {}, pack) ?? []
  if (!standing.includes(entity)) return null
  return at(at(site().figures, pack) ?? {}, entity) ?? null
}

/** The day is the build's own, not the snapshot's: no honest clock can be behind it. */
export async function dailyPuzzles(): Promise<Daily | null> {
  const { daily } = site()
  return daily && { ...daily, builtDay: dayAt(Date.now()) }
}

/*
 * Every address the build renders. The routes set `dynamicParams = false`, so
 * anything not listed here is a 404 that costs nothing.
 */

export async function atlasPages(): Promise<{ region: string; pack: string }[]> {
  return Object.entries(site().regions).flatMap(([region, { packs }]) =>
    packs.map((pack) => ({ region, pack: pack.slug })))
}

/** A region with an atlas has a tour index, even one with no tours to list yet. */
export async function tourIndexPages(): Promise<{ region: string }[]> {
  return Object.keys(site().regions).map((region) => ({ region }))
}

/** `/<tour>` and `/<tour>/<n>` for every stop: the player writes the second into the address bar. */
export async function tourPages(): Promise<{ region: string; tour: string; stop: string[] }[]> {
  return Object.entries(site().tours).flatMap(([tour, { region, stops }]) => [
    { region, tour, stop: [] },
    ...stops.map((_, index) => ({ region, tour, stop: [String(index + 1)] })),
  ])
}

export async function entityPages(): Promise<EntityPage[]> {
  return Object.entries(site().standing).flatMap(([region, packs]) =>
    Object.entries(packs).flatMap(([pack, slugs]) =>
      slugs.map((entity) => ({ region, pack, entity }))))
}
