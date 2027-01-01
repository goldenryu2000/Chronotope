import { midSpan, presence, withActiveSpan, type ActiveSpan } from '../data/entitySpan'
import type { AtlasView, Region, SearchIndex } from '../data/schemas'
import { fitPlate, frame, GAP, project, unproject, type Insets, type Viewport } from '../layout/safeArea'
import type { BBox } from '../lib/bbox'

export type IndexPack = SearchIndex['packs'][number]
export type IndexFigure = IndexPack['figures'][number]

/** What is on screen when a result is chosen, which decides how to get to it. */
export interface Standing {
  region: Pick<Region, 'bbox' | 'minZoom' | 'maxZoom'>
  year: number
  /** The pack on the map, and the layers lit over it. */
  pack: string
  layers: readonly string[]
  viewport: Viewport
  /** What the overlays will cover once we arrive, not what they cover now. */
  insets: Insets
}

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** The years the map can show a figure, given what their pack can show here. */
export function shownYears(pack: IndexPack, figure: IndexFigure): ActiveSpan {
  const { from, to } = withActiveSpan(figure, pack.activeOffset)
  const { start, end } = pack.range
  return { from: clamp(from, start, end), to: clamp(to, start, end) }
}

/** Whether a figure is properly on the map at a year, rather than fading in or out of it. */
export function comfortable(span: ActiveSpan, year: number): boolean {
  return presence(span, year) >= 0.5
}

/**
 * The year to meet someone in.
 *
 * The year on screen, if they are there: a reader standing in 402 BCE who
 * looks up Socrates is asking about him then, and moving the timeline would
 * answer something else. It is the rule a pack switch follows. Otherwise the
 * middle of their time, away from the fade at either end.
 */
export function yearFor(span: ActiveSpan, year: number): number {
  if (comfortable(span, year)) return year
  // There is no year 0 to stand in.
  return midSpan(span) || 1
}

/**
 * How close to go, as a share of the way from the plate's farthest zoom to its
 * nearest. Close enough to tell a city from its neighbour, far enough to see
 * whose borders it lay inside. A share, so a regional plate goes closer.
 */
const CLOSENESS = 0.6

function restingZoom({ minZoom, maxZoom }: Standing['region']): number {
  return minZoom + (maxZoom - minZoom) * CLOSENESS
}

/**
 * The zoom at which a figure can be put clear of the overlays.
 *
 * Usually the resting one. But the map has edges and the camera stops at them,
 * so somebody near one cannot be brought to the middle of the clear area: at
 * the resting zoom, Aotearoa stays under the panel however far east we point.
 * Closer in, the same few degrees of sea are wide enough. A quarter step at a
 * time, as `reveal` does it. Starting from `start`, for a view that has chosen
 * its own distance and only needs it to work.
 */
export function clearZoom(
  subject: readonly [number, number], { region, viewport, insets }: Pick<Standing, 'region' | 'viewport' | 'insets'>,
  start = restingZoom(region),
): number {
  const margin = GAP * 2
  for (let zoom = start; zoom < region.maxZoom; zoom += 0.25) {
    const world = project([180, 0], zoom).x
    const at = project(subject, zoom)
    const wanted = project(frame(subject, zoom, subject, viewport, insets, margin), zoom)
    const stop = (value: number, half: number) =>
      world <= 2 * half ? world / 2 : clamp(value, half, world - half)
    const x = at.x - stop(wanted.x, viewport.width / 2) + viewport.width / 2
    const y = at.y - stop(wanted.y, viewport.height / 2) + viewport.height / 2
    if (
      x >= insets.left + margin && x <= viewport.width - insets.right - margin &&
      y >= insets.top + margin && y <= viewport.height - insets.bottom - margin
    ) return zoom
  }
  return region.maxZoom
}

/** Standing in front of a figure: their pack, a year of theirs, open, and in the clear. */
export function figureView(pack: IndexPack, figure: IndexFigure, standing: Standing): AtlasView {
  const at: [number, number] = [figure.lng, figure.lat]
  return {
    pack: pack.slug,
    year: yearFor(shownYears(pack, figure), standing.year),
    entityId: figure.slug,
    camera: { center: at, zoom: clearZoom(at, standing) },
    // A view replaces what is lit. A reader who lit a road and then looked
    // somebody up along it did not ask for the road to go out.
    layers: [...standing.layers],
  }
}

/**
 * A layer lit, at a year it draws, with all of it in view.
 *
 * On whichever pack is showing, since a layer belongs to none. Nobody stays
 * open: the view is about the route, and the panel would cover some of it.
 */
export function layerView(
  layer: { slug: string; valid: { start: number; end: number } },
  extent: BBox,
  range: { start: number; end: number },
  standing: Standing,
): AtlasView {
  const from = clamp(layer.valid.start, range.start, range.end)
  const to = clamp(layer.valid.end, range.start, range.end)
  const drawn = standing.year >= from && standing.year <= to

  const [west, south, east, north] = extent
  const a = project([west, south], 0)
  const b = project([east, north], 0)
  // A line that ran exactly to the edge of the screen would look cut off by it.
  const { left, right, top, bottom } = standing.insets
  const margin = GAP * 2
  const padded = { left: left + margin, right: right + margin, top: top + margin, bottom: bottom + margin }
  const { zoom } = fitPlate(extent, standing.viewport, padded, {
    min: standing.region.minZoom, max: restingZoom(standing.region),
  })

  return {
    pack: standing.pack,
    year: drawn ? standing.year : midSpan({ from, to }) || 1,
    entityId: null,
    camera: { center: unproject({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, 0), zoom },
    layers: [...new Set([...standing.layers, layer.slug])],
  }
}
