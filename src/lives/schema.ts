import { z } from 'zod'
// The import also turns off Zod's eval probe before any schema here is built;
// see the note at the top of that file.
import { SLUG_PATTERN } from '../data/schemas'
import { midSpan } from '../data/entitySpan'

/**
 * One person's journey, stage by stage, as it is authored in `data/lives/`
 * and as a browser reads it.
 *
 * A pin puts a figure in one town for their whole life, which is a useful lie:
 * plenty of them crossed a continent. This is the longer version, and it is
 * strict because it makes far more claims than a pin does. Every stage says
 * how sure we are of it and where that can be checked, and a stretch nobody
 * knows about is written down as a gap rather than filled.
 */

const Slug = z.string().max(64).regex(SLUG_PATTERN)
/** Plain signed years, as everywhere. There is no year 0. */
const Year = z.number().int().min(-4000).max(2200).refine((year) => year !== 0, 'there is no year 0')

/**
 * How well a stage is known.
 *
 * - `attested`: early evidence, or evidence most historians accept.
 * - `traditional`: told by later or devotional accounts, without early proof.
 * - `disputed`: historians disagree about whether, or where, it happened.
 */
export const CERTAINTIES = ['attested', 'traditional', 'disputed'] as const

const SourceSchema = z.strictObject({
  title: z.string().min(1).max(120),
  /** Rendered as a link, so https to a real domain and nothing else. */
  url: z.url({ protocol: /^https$/, hostname: z.regexes.domain }).max(300),
})

const StageSchema = z
  .strictObject({
    /** The place under the name it had then. */
    place: z.string().min(1).max(60),
    /** What it is called or near now, where that is a different answer. */
    today: z.string().min(1).max(60).optional(),
    lng: z.number().min(-180).max(180),
    lat: z.number().min(-85).max(85),
    year: Year,
    endYear: Year.optional(),
    /**
     * `undated` makes `year` and `endYear` a window the stage falls somewhere
     * inside, known only from what comes before and after it in the story.
     */
    dating: z.enum(['exact', 'about', 'undated']).default('exact'),
    certainty: z.enum(CERTAINTIES),
    text: z.string().min(20).max(320),
    /** Where the sources disagree about the date, or what is unclear about it. */
    dateNote: z.string().min(10).max(200).optional(),
    /** What is missing or skipped between the previous stage and this one. */
    gap: z.string().min(10).max(200).optional(),
    sources: z.array(SourceSchema).min(1).max(6),
  })
  .refine((stage) => stage.endYear === undefined || stage.endYear > stage.year, {
    message: 'endYear must be after year', path: ['endYear'],
  })
  .refine((stage) => stage.dating !== 'undated' || stage.endYear !== undefined, {
    message: 'an undated stage needs the window it falls in', path: ['endYear'],
  })

/** The year the atlas stands at for a stage. */
export function stageYear(stage: { year: number; endYear?: number; dating?: string }): number {
  if (stage.dating !== 'undated' || stage.endYear === undefined) return stage.year
  // There is no year 0 to stand in.
  return midSpan({ from: stage.year, to: stage.endYear }) || 1
}

export const LifeSchema = z
  .strictObject({
    pack: Slug,
    entity: Slug,
    /** The figure's own years as the pack has them, checked against it at build. */
    span: z.strictObject({ start: Year, end: Year }),
    /** What the whole account rests on. */
    note: z.string().min(20).max(400),
    stages: z.array(StageSchema).min(2).max(30),
  })
  .superRefine(({ span, stages }, context) => {
    stages.forEach((stage, index) => {
      const fail = (message: string) =>
        context.addIssue({ code: 'custom', message, path: ['stages', index] })

      const previous = stages[index - 1]
      if (previous && (stage.year < previous.year || stageYear(stage) < stageYear(previous))) {
        fail('stages must be in chronological order')
      }
      if (previous && previous.lng === stage.lng && previous.lat === stage.lat) {
        fail('two stages running in one place are one stage')
      }
      const outside = stage.year < span.start || (stage.endYear ?? stage.year) > span.end
      if (outside && !stage.dateNote) fail('a year outside the lifetime must be explained')
    })
  })

export type Life = z.infer<typeof LifeSchema>
export type Stage = Life['stages'][number]
export type Certainty = Stage['certainty']
