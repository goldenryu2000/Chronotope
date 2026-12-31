import { z } from 'zod'
import { SLUG_PATTERN } from '../data/schemas'
import { LicenceSchema } from '../data/licences'

/*
 * What the browser is handed for one day, and what it will accept.
 *
 * `../data/schemas` is imported for more than the slug: it turns off Zod's
 * `Function("")` probe, which the production CSP reports as a violation.
 */

const Slug = z.string().regex(SLUG_PATTERN)
const Year = z.number().int().min(-4000).max(2200)
const Lng = z.number().min(-180).max(180)
const Lat = z.number().min(-90).max(90)

/** Ten hex digits: enough that three hundred figures never collide. */
export const KEY_PATTERN = /^[0-9a-f]{10}$/

const ClueSchema = z.object({ label: z.string().min(1), text: z.string().min(1) })
export type Clue = z.infer<typeof ClueSchema>

const CompanySchema = z.object({
  pack: Slug,
  slug: Slug,
  name: z.string().min(1),
  place: z.string().min(1),
})

export const PuzzleSchema = z.object({
  key: z.string().regex(KEY_PATTERN),
  region: Slug,
  pack: z.object({ slug: Slug, title: z.string().min(1) }),
  /** Under this site's own `/images/`, nowhere else. */
  image: z.string().regex(/^\/images\/[a-z0-9-]+\/[A-Za-z0-9._-]+$/),
  /** The picture's author when that names nobody it should not, else null. */
  creditWhilePlaying: z.string().nullable(),
  span: z.string().min(1),
  clues: z.array(ClueSchema).min(1),
  /**
   * The answer, in the same file as the question. Anyone who opens the network
   * tab can read it, and is welcome to: hiding it would take a server.
   */
  answer: z.object({
    slug: Slug,
    name: z.string().min(1),
    start: Year,
    end: Year,
    fuzzy: z.boolean(),
    spanLabel: z.string().min(1),
    lng: Lng,
    lat: Lat,
    place: z.string().min(1),
    blurb: z.string().min(1),
    ideas: z.array(z.string()),
    credit: z.object({
      credit: z.string().min(1),
      licence: LicenceSchema,
      source: z.url({ protocol: /^https$/, hostname: z.regexes.domain }),
    }),
    /** The year the reveal stands at: the middle of their time on the map. */
    moment: Year,
    /** Whose land the pin stood on that year, where the corpus names one. */
    territory: z.string().nullable(),
    /** Others on the map that year. */
    company: z.array(CompanySchema),
  }),
})

export type Puzzle = z.infer<typeof PuzzleSchema>
