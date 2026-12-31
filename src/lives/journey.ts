import { contains, type BBox } from '../lib/bbox'
import { formatYear } from '../lib/year'
import { fitPlate, GAP, project, unproject, type Insets, type Viewport } from '../layout/safeArea'
import type { CameraTarget } from '../state/store'
import type { Certainty, Life, Stage } from './schema'

/** Which journeys there are to follow on a plate, for a page to be handed. */
export interface LifeOffer {
  pack: string
  entity: string
  /** How many stages, so the offer and an address can be checked before a fetch. */
  stages: number
}

/** The address of a journey's document. The figure's own page, and one file under it. */
export function lifeUrl(region: string, pack: string, entity: string): string {
  return `/${region}/${pack}/${entity}/life.json`
}

/**
 * Whether a plate can show a journey.
 *
 * All of it or none. A route cut off at the plate's edge would show someone
 * arriving from nowhere, and leave the stage being read off the map and out of
 * the camera's reach. The figure's own page lists every stage on any plate,
 * because text has no edges.
 */
export function fitsPlate(life: Pick<Life, 'stages'>, bbox: BBox): boolean {
  return life.stages.every((stage) => contains(bbox, stage.lng, stage.lat))
}

/** "384 BCE", "c. 1014 to 1015 CE", "Undated, between 497 and 484 BCE". */
export function formatDates({ year, endYear, dating }: Pick<Stage, 'year' | 'endYear' | 'dating'>): string {
  if (endYear === undefined) return `${dating === 'about' ? 'c. ' : ''}${formatYear(year)}`
  // One era is said once; a stretch across the epoch needs both.
  const from = year < 0 === endYear < 0 ? String(Math.abs(year)) : formatYear(year)
  if (dating === 'undated') return `Undated, between ${from} and ${formatYear(endYear)}`
  return `${dating === 'about' ? 'c. ' : ''}${from} to ${formatYear(endYear)}`
}

/** Whether the map is at a stage's time, or the reader has scrubbed away from it. */
export function atStage(stage: Stage, year: number): boolean {
  return year >= stage.year && year <= (stage.endYear ?? stage.year)
}

/** A leg is only as sure as the less certain of its two ends. */
export function legIsSure(from: Stage, to: Stage): boolean {
  return from.certainty === 'attested' && to.certainty === 'attested'
}

export const CERTAINTY_LABEL: Record<Certainty, string> = {
  attested: 'Well attested',
  traditional: 'Tradition',
  disputed: 'Disputed',
}

export const CERTAINTY_MEANING: Record<Certainty, string> = {
  attested: 'Early evidence, or evidence most historians accept.',
  traditional: 'Told by later accounts, without early proof.',
  disputed: 'Historians disagree about whether, or where, this happened.',
}

/** Points along a leg. Enough that the bow reads as a curve at any zoom here. */
const LEG_POINTS = 32

/**
 * The line drawn between two stages, bowed to the traveller's left.
 *
 * A curve, for two reasons. Nobody knows the road, and a ruled line across a
 * mountain range looks like a claim to; and Plato sailed to Syracuse and back
 * three times, which as straight lines is one line. Always bowing to the left
 * puts out and back on opposite sides, and each repeat bows a little further.
 */
export function legPath(from: Stage, to: Stage, repeats = 0): [number, number][] {
  const a = project([from.lng, from.lat], 0)
  const b = project([to.lng, to.lat], 0)
  const bow = 0.14 + repeats * 0.09
  // The control point of a quadratic curve, off to the left of a to b.
  const control = {
    x: (a.x + b.x) / 2 + (b.y - a.y) * bow,
    y: (a.y + b.y) / 2 - (b.x - a.x) * bow,
  }
  return Array.from({ length: LEG_POINTS + 1 }, (_, index) => {
    const t = index / LEG_POINTS
    const [p, q, r] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2]
    return unproject({ x: a.x * p + control.x * q + b.x * r, y: a.y * p + control.y * q + b.y * r }, 0)
  })
}

export interface Leg {
  path: [number, number][]
  sure: boolean
}

/** Every leg of a journey, the first of them arriving at the second stage. */
export function legsOf(life: Pick<Life, 'stages'>): Leg[] {
  const seen = new Map<string, number>()
  return life.stages.slice(1).map((stage, index) => {
    const from = life.stages[index]
    const key = `${from.lng},${from.lat}>${stage.lng},${stage.lat}`
    const repeats = seen.get(key) ?? 0
    seen.set(key, repeats + 1)
    return { path: legPath(from, stage, repeats), sure: legIsSure(from, stage) }
  })
}

/** The first part of a path, for drawing it as it is travelled. */
export function partOf(path: readonly [number, number][], share: number): [number, number][] {
  if (share >= 1) return [...path]
  const reach = Math.max(0, share) * (path.length - 1)
  const whole = Math.floor(reach)
  const [a, b] = [path[whole], path[whole + 1]]
  const rest = reach - whole
  return [...path.slice(0, whole + 1), [a[0] + (b[0] - a[0]) * rest, a[1] + (b[1] - a[1]) * rest]]
}

export interface Frame {
  region: { minZoom: number; maxZoom: number }
  viewport: Viewport
  insets: Insets
}

/**
 * How close a stage is ever shown, as a share of the way in. Any nearer and a
 * short step, Jerusalem to Hebron, fills the screen with two hills and none of
 * the country they are in.
 */
const CLOSEST = 0.75

/**
 * Where to look for a stage: at the leg that led to it, with the stage itself
 * promised clear of the overlays.
 *
 * The leg, because the point of a stage is that it was somewhere else. The
 * zoom is whatever holds both ends, and `subject` is what makes `MapCanvas`
 * keep the arrival out from under the card if the two disagree.
 */
export function stageCamera(life: Pick<Life, 'stages'>, index: number, frame: Frame): CameraTarget {
  const { region, viewport, insets } = frame
  const stage = life.stages[index]
  const from = life.stages[Math.max(0, index - 1)]
  const box: BBox = [
    Math.min(from.lng, stage.lng), Math.min(from.lat, stage.lat),
    Math.max(from.lng, stage.lng), Math.max(from.lat, stage.lat),
  ]
  // Wider at the sides, where half of a place's name hangs past its mark, and
  // never so much that a phone has no room left to fit the leg into.
  const tall = Math.min(GAP * 4, (viewport.height - insets.top - insets.bottom) * 0.25)
  const wide = Math.min(GAP * 6, (viewport.width - insets.left - insets.right) * 0.25)
  const padded: Insets = {
    top: insets.top + tall, right: insets.right + wide,
    bottom: insets.bottom + tall, left: insets.left + wide,
  }
  const closest = region.minZoom + (region.maxZoom - region.minZoom) * CLOSEST
  // The opening stage has no leg. A box of no size would ask for the nearest
  // zoom there is; standing a little further back shows whose country it was.
  const max = index === 0 ? region.minZoom + (region.maxZoom - region.minZoom) * 0.65 : closest
  const { zoom } = fitPlate(box, viewport, padded, { min: region.minZoom, max })

  const a = project([box[0], box[1]], 0)
  const b = project([box[2], box[3]], 0)
  return {
    center: unproject({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 0),
    zoom,
    subject: [stage.lng, stage.lat],
  }
}
