import './load-env'

import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { asc } from 'drizzle-orm'
import { db } from '../src/db/client'
import { packs } from '../src/db/schema'
import { publishedAtlases } from '../src/read/atlasIndex'
import { currentArtifactUrl } from '../src/read/currentArtifact'
import { currentTourUrl, publishedTours, tourOpening, toursOnRegion } from '../src/read/currentTour'
import { dailyPuzzles } from '../src/read/dailyPuzzles'
import { entityPages } from '../src/read/entityPages'
import { entityRecord } from '../src/read/entityRecord'
import { borderSpan, heroFrames } from '../src/read/heroFrames'
import { flattenPlates } from '../src/read/kin'
import { freePortraits, tourCovers } from '../src/read/landingPortraits'
import { plateTree } from '../src/read/regionKin'
import { layersOnRegion } from '../src/read/regionLayers'
import { packsOnRegion } from '../src/read/regionPacks'
import { searchIndex } from '../src/read/searchIndex'
import { ARTIFACTS, type SiteContent } from '../src/read/siteContent'

export const SNAPSHOT_FILE = 'data/site.json'

/** Everything the pages ask, answered from the database. See `src/read/site.ts`. */
export async function siteContent(): Promise<SiteContent> {
  // The queries write artifact addresses out in full. Here that is a mark for
  // the build to replace with wherever it is being built for.
  process.env.NEXT_PUBLIC_ARTIFACT_BASE_URL = ARTIFACTS

  const [atlases, plates, tourIndex, covers, packRows, pages] = await Promise.all([
    publishedAtlases(), plateTree(), publishedTours(), tourCovers(),
    db.select({ slug: packs.slug, title: packs.title, subtitle: packs.subtitle }).from(packs).orderBy(asc(packs.slug)),
    entityPages(),
  ])
  if (atlases.length === 0) {
    throw new Error('nothing is published, and an empty snapshot would empty the site. Run scripts/publish-all.ts first')
  }

  const content: SiteContent = {
    atlases, plates, tourIndex,
    tourCovers: Object.fromEntries(covers),
    packs: {}, regions: {}, tours: {}, figures: {}, standing: {},
    hero: null, daily: null,
  }

  for (const { slug, title, subtitle } of packRows) {
    content.packs[slug] = { title, subtitle, artifactUrl: await currentArtifactUrl('packs', slug) }
  }

  for (const { plate: { slug, title } } of flattenPlates(plates)) {
    const [artifactUrl, regionPacks, layers, tours, search, portraits] = await Promise.all([
      currentArtifactUrl('regions', slug), packsOnRegion(slug), layersOnRegion(slug),
      toursOnRegion(slug), searchIndex(slug), freePortraits(slug),
    ])
    content.regions[slug] = { title, artifactUrl, packs: regionPacks, layers, tours, search, portraits }

    for (const { slug: tour, title, subtitle, description, stops } of tours) {
      const openings = await Promise.all(Array.from({ length: stops }, (_, index) => tourOpening(tour, index + 1)))
      content.tours[tour] = {
        region: slug, title, subtitle, description,
        artifactUrl: await currentTourUrl(tour),
        stops: openings.map((opening, index) => {
          if (!opening) throw new Error(`tour ${tour} has ${stops} stops but no stop ${index + 1}`)
          return opening
        }),
      }
    }

    // Only packs that open here: a page's one way back is to that atlas.
    content.standing[slug] = {}
    for (const { slug: pack } of regionPacks) {
      const here = pages.filter((page) => page.region === slug && page.pack === pack)
        .map((page) => page.entity).sort()
      content.standing[slug][pack] = here
      const figures = (content.figures[pack] ??= {})
      for (const entity of here) {
        if (figures[entity]) continue
        const record = await entityRecord(slug, pack, entity)
        if (!record) throw new Error(`${slug}/${pack}/${entity} is listed but has no record`)
        figures[entity] = record
      }
    }
  }

  const [first] = atlases
  content.hero = {
    region: first.slug, span: await borderSpan(first.slug), frames: await heroFrames(first.slug),
  }

  const daily = await dailyPuzzles()
  content.daily = daily && { region: daily.region, packs: daily.packs, puzzles: daily.puzzles }
  return content
}

async function run() {
  const text = `${JSON.stringify(await siteContent(), null, 1)}\n`
  // For a gate: says whether the committed file still matches the database.
  if (process.argv.includes('--check')) {
    if (readFileSync(SNAPSHOT_FILE, 'utf8') !== text) {
      throw new Error(`${SNAPSHOT_FILE} is out of date. Run \`make snapshot\` and commit it.`)
    }
    console.log(`${SNAPSHOT_FILE} matches the database`)
    return
  }
  writeFileSync(SNAPSHOT_FILE, text)
  console.log(`Wrote ${SNAPSHOT_FILE} (${(text.length / 1e3).toFixed(0)} KB)`)
}

const isMain = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(process.argv[1]).href

if (isMain) {
  run()
    .catch((err) => {
      console.error(err)
      process.exitCode = 1
    })
    .finally(async () => {
      await db.$client.end()
    })
}
