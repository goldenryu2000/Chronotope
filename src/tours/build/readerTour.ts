import { z } from 'zod'
import { AtlasViewSchema } from '../../data/schemas'

/**
 * A tour as a reader writes one: the title, and for each stop a view and words.
 *
 * Nothing else is carried. Where a stop stands is looked up from the figure it
 * shows, so a link cannot say a place the atlas does not.
 */

export const MAX_STOPS = 12
/** In UTF-16 units, which is what `maxlength` counts as well. Our own longest stop is 499. */
export const MAX_TITLE = 80
export const MAX_TEXT = 600
/** More than any plate offers today, and few enough to draw at once. */
const MAX_LAYERS = 12

/** What a tour is called when its writer has not said. */
export const UNTITLED = 'Untitled tour'

/*
 * What text may not hold: control characters, the marks that reverse or reorder
 * a line (a title could otherwise be made to read as something it does not
 * say), and characters that take no space. The two joiners stay. Persian,
 * Hindi and family emoji are spelt with them.
 */
const FORBIDDEN = new RegExp(
  '[\\u0000-\\u0009\\u000b-\\u001f\\u007f-\\u009f\\u00ad\\u061c\\u180e\\u200b\\u200e\\u200f'
  + '\\u202a-\\u202e\\u2060-\\u206f\\ufeff\\ufff9-\\ufffb]', 'g')

/** Half of a character cut in two, which cannot be written as UTF-8. */
const LONE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g

/** Text over several lines, with at most one blank one between paragraphs. */
export function cleanText(text: string): string {
  return text
    .replace(/\r\n?|[\u2028\u2029]/g, '\n')
    .replace(/\t/g, ' ')
    .replace(FORBIDDEN, '')
    .replace(LONE, '')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** The same on one line. */
export const cleanLine = (text: string) => cleanText(text).replace(/\s+/g, ' ')

const Line = z.string().max(MAX_TITLE).transform(cleanLine)
const Text = z.string().max(MAX_TEXT).transform(cleanText)

export const ReaderStopSchema = AtlasViewSchema.extend({
  year: AtlasViewSchema.shape.year.refine((year) => year !== 0, 'there is no year 0'),
  camera: z.object({
    center: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
    zoom: z.number().min(0).max(22),
  }),
  layers: AtlasViewSchema.shape.layers.unwrap().max(MAX_LAYERS),
  title: Line,
  text: Text,
})

export const ReaderTourSchema = z.object({
  title: Line,
  stops: z.array(ReaderStopSchema).max(MAX_STOPS),
})

export type ReaderStop = z.infer<typeof ReaderStopSchema>
export type ReaderTour = z.infer<typeof ReaderTourSchema>
/** The part of a stop that is where it stands, without the words. */
export type StopView = Omit<ReaderStop, 'title' | 'text'>
