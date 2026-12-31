import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fitsPlate, type LifeOffer } from '../lives/journey'
import { LifeSchema, type Life } from '../lives/schema'
import { flattenPlates } from './kin'
import { entityPages, entityRecord, plateTree } from './site'

const LIVES_DIR = join(process.cwd(), 'data', 'lives')

let cached: Life[] | undefined

/**
 * Every journey in `data/lives/`, checked.
 *
 * Files, not rows. A journey is authored here and read nowhere but the pages
 * this build writes, so a table would add a migration, an import and a publish
 * step between the two and answer no question that the file does not. Runs at
 * build only, like everything in this directory, and a file that breaks the
 * schema stops the build with its name.
 */
export function authoredLives(): Life[] {
  cached ??= readdirSync(LIVES_DIR).filter((name) => name.endsWith('.json')).sort().map((name) => {
    const parsed = LifeSchema.safeParse(JSON.parse(readFileSync(join(LIVES_DIR, name), 'utf8')))
    if (!parsed.success) throw new Error(`data/lives/${name}: ${parsed.error.message}`)
    if (`${parsed.data.entity}.json` !== name) throw new Error(`data/lives/${name} is about ${parsed.data.entity}`)
    return parsed.data
  })
  return cached
}

/** One figure's journey, or null. Not narrowed to a plate: the figure's page prints it whole. */
export function lifeOf(pack: string, entity: string): Life | null {
  return authoredLives().find((life) => life.pack === pack && life.entity === entity) ?? null
}

export interface RegionLife extends LifeOffer {
  name: string
  span: Life['span']
}

/**
 * The journeys a plate offers: a published pack, a figure the plate draws, and
 * a journey that stays inside its edges (`fitsPlate`).
 *
 * The figure's years are checked here against the pack's own record. A journey is
 * written against them, and one that had quietly stopped agreeing would have a
 * man teaching after the atlas has buried him.
 */
export async function livesOnRegion(regionSlug: string): Promise<RegionLife[]> {
  const found = flattenPlates(await plateTree()).find(({ plate }) => plate.slug === regionSlug)
  if (!found) return []

  const here = (await entityPages()).filter((page) => page.region === regionSlug)
  const offers = await Promise.all(here.map(async ({ pack, entity }): Promise<RegionLife[]> => {
    const life = lifeOf(pack, entity)
    const figure = life && await entityRecord(regionSlug, pack, entity)
    if (!life || !figure) return []
    if (life.span.start !== figure.start || life.span.end !== figure.end) {
      throw new Error(`data/lives/${entity}.json says ${life.span.start} to ${life.span.end}, `
        + `the ${pack} pack says ${figure.start} to ${figure.end}`)
    }
    if (!fitsPlate(life, found.plate.bbox)) return []
    return [{ pack, entity, stages: life.stages.length, name: figure.name, span: life.span }]
  }))
  return offers.flat().sort((a, b) => a.span.start - b.span.start || a.entity.localeCompare(b.entity))
}
