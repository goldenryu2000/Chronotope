import { presence, withActiveSpan } from '../../data/entitySpan'
import type { SearchIndex, TourStop } from '../../data/schemas'
import { CAMERA_PAD, pad, type BBox } from '../../lib/bbox'
import { formatYear } from '../../lib/year'
import type { RegionLayer } from '../../read/regionLayers'
import { clearZoom, type Standing } from '../../search/travel'
import { CAMERA_DEGREES, validateView, type LayerBounds, type ViewContext } from '../validateView'
import {
  cleanLine, cleanText, MAX_TITLE, UNTITLED, type ReaderStop, type ReaderTour, type StopView,
} from './readerTour'

/**
 * What makes a reader's stop an honest one.
 *
 * The rules are `validateView`'s, the ones our own tours are published under.
 * They read the search index instead of the packs: it holds every figure on the
 * plate with their years and place, and is one small file.
 */

type Figure = SearchIndex['packs'][number]['figures'][number]

interface PackFacts {
  context: ViewContext['pack']
  figures: ReadonlyMap<string, Figure>
}

export interface Facts {
  region: ViewContext['region']
  packs: ReadonlyMap<string, PackFacts>
  layers: ReadonlyMap<string, LayerBounds>
  names: ReadonlyMap<string, string>
}

export function factsFrom(
  region: { id: string; bbox: BBox },
  index: SearchIndex,
  packs: readonly { slug: string }[],
  layers: readonly RegionLayer[],
): Facts {
  const offered = new Set(packs.map((pack) => pack.slug))
  const extents = new Map(index.layers.map((layer) => [layer.slug, layer.extent]))
  const indexed = index.packs.filter((pack) => offered.has(pack.slug))
  return {
    region: {
      id: region.id,
      bbox: [...region.bbox],
      // The index has already narrowed each pack's years to the region's.
      range: { start: -Infinity, end: Infinity },
    },
    packs: new Map(indexed.map((pack) => [pack.slug, {
      context: {
        id: pack.slug, range: pack.range, activeOffset: pack.activeOffset,
        entities: pack.figures.map((figure) => ({ ...figure, id: figure.slug })),
      },
      figures: new Map(pack.figures.map((figure) => [figure.slug, figure])),
    }])),
    layers: new Map(layers.flatMap((layer) => {
      const bbox = extents.get(layer.slug)
      return bbox ? [[layer.slug, { ...layer.valid, bbox }] as const] : []
    })),
    names: new Map(layers.map((layer) => [layer.slug, layer.name])),
  }
}

/** Who or what a stop is about, for a list and for a title nobody has written. */
export function subjectOf(view: Pick<StopView, 'pack' | 'entityId' | 'layers'>, facts: Facts): string {
  if (view.entityId) return facts.packs.get(view.pack)?.figures.get(view.entityId)?.name ?? 'Unknown figure'
  return view.layers.map((slug) => facts.names.get(slug) ?? 'Unknown layer').join(', ')
}

/** Why the atlas cannot show a view, in words for whoever is making it, or null if it can. */
export function whyNot(view: StopView, facts: Facts): string | null {
  const pack = facts.packs.get(view.pack)
  if (!pack) return 'That collection is not on this map.'
  const problem = validateView(view, { region: facts.region, pack: pack.context, layers: facts.layers })
    .find(({ level }) => level === 'error')
  if (!problem) return null

  const figure = view.entityId ? pack.figures.get(view.entityId) : undefined
  switch (problem.rule) {
    case 1: return 'That figure is not on this map.'
    case 2: {
      if (!figure) break
      const { from, to } = withActiveSpan(figure, pack.context.activeOffset)
      return `${figure.name} is not on the map in ${formatYear(view.year)}. `
        + `The map shows them from ${formatYear(from)} to ${formatYear(to)}.`
    }
    case 4: return `This map does not reach ${formatYear(view.year)}.`
    case 5: return `A layer here is not drawn in ${formatYear(view.year)}.`
    case 7: if (view.layers.length === 0) return 'Nobody is open and no layer is lit.'
  }
  return 'The map is turned away from what this stop is about.'
}

/**
 * A wide desktop with both columns in use, which is the hardest screen to clear:
 * the wider the window, the less a map of the whole world can be moved in it.
 */
const WIDEST = { viewport: { width: 1920, height: 1080 }, insets: { top: 110, right: 360, bottom: 250, left: 360 } }

/**
 * How close a stop has to be for its figure to stand clear of the cards.
 *
 * As close as the reader was, and closer only if it must be. Somebody in the
 * far east of a map of the whole world is under the panel about them, and the
 * map ends before the camera can move them out.
 */
export function closeEnough(
  view: StopView, facts: Facts, region: { bbox: BBox; minZoom: number; maxZoom: number },
  screen: Pick<Standing, 'viewport' | 'insets'>,
): StopView {
  const figure = view.entityId && facts.packs.get(view.pack)?.figures.get(view.entityId)
  if (!figure) return view
  const zoom = Math.max(...[screen, WIDEST].map((on) =>
    clearZoom([figure.lng, figure.lat], { region: { ...region, bbox: [...region.bbox] }, ...on }, view.camera.zoom)))
  return { ...view, camera: { ...view.camera, zoom: hundredth(zoom) } }
}

/** What is on the map at the moment of adding. */
export interface OnScreen {
  pack: string
  year: number
  entityId: string | null
  layers: readonly string[]
}

export interface Aim {
  center: [number, number]
  zoom: number
}

/**
 * The view on screen as a stop, or what has to change before it can be one.
 *
 * A reader is not asked to fix what can be settled for them. A layer lit but
 * not drawn this year is left out, since it shows nothing. A figure on the very
 * edge of their years, where a pin is fully faded, is taken a year further in.
 * And the camera is brought close enough to hold what the stop is about:
 * someone opened from a map of the whole world is a third of it away from the
 * middle.
 */
export function stopFrom(screen: OnScreen, aim: Aim, facts: Facts): StopView | { reason: string } {
  const pack = facts.packs.get(screen.pack)
  const figure = screen.entityId ? pack?.figures.get(screen.entityId) : undefined

  let { year } = screen
  if (pack && figure) {
    const span = withActiveSpan(figure, pack.context.activeOffset)
    if (presence(span, year) === 0) {
      const inward = year === span.from ? 1 : year === span.to ? -1 : 0
      const next = year + inward || inward
      if (presence(span, next) > 0) year = next
    }
  }

  const drawn = screen.layers.filter((slug) => {
    const layer = facts.layers.get(slug)
    return layer && year >= layer.start && year <= layer.end
  })
  if (!screen.entityId && drawn.length === 0) {
    return {
      reason: screen.layers.length > 0
        ? `The layers you have lit are not drawn in ${formatYear(year)}. Move the year, or open someone.`
        : 'Open someone on the map or light a layer, and it can be a stop.',
    }
  }

  const view: StopView = {
    pack: screen.pack, year, entityId: screen.entityId, layers: drawn,
    camera: {
      center: steady(aim.center, figure, drawn, facts).map(hundredth) as [number, number],
      zoom: hundredth(clamp(aim.zoom, 0, 22)),
    },
  }
  const reason = whyNot(view, facts)
  return reason ? { reason } : view
}

/** A hundredth of a degree is a kilometre. A camera needs no better, and a link is shorter for it. */
const hundredth = (value: number) => Math.round(value * 100) / 100

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** The nearest point to where the camera is aimed that still has the subject in view. */
function steady(
  [lng, lat]: [number, number], figure: Figure | undefined, layers: readonly string[], facts: Facts,
): [number, number] {
  let at: [number, number] = [lng, lat]
  // A little inside the limit, so rounding for the link cannot push it over.
  const near = CAMERA_DEGREES - 0.5
  if (figure) {
    const [dx, dy] = [lng - figure.lng, lat - figure.lat]
    const share = Math.min(1, near / Math.hypot(dx, dy))
    at = [figure.lng + dx * share, figure.lat + dy * share]
  } else {
    const boxes = layers.flatMap((slug) => facts.layers.get(slug)?.bbox ?? [])
    const edge = (side: number) => boxes.filter((_, position) => position % 4 === side)
    at = [
      clamp(lng, Math.min(...edge(0)) - near, Math.max(...edge(2)) + near),
      clamp(lat, Math.min(...edge(1)) - near, Math.max(...edge(3)) + near),
    ]
  }
  const [west, south, east, north] = pad(facts.region.bbox, CAMERA_PAD * 0.98)
  return [clamp(at[0], west, east), clamp(at[1], south, north)]
}

/** A tour fit to send: blanks filled in, and only the stops the atlas can show. */
export function finished(tour: ReaderTour, facts: Facts): ReaderTour {
  return {
    title: cleanLine(tour.title) || UNTITLED,
    stops: tour.stops.filter((stop) => whyNot(stop, facts) === null)
      .map((stop) => ({
        ...stop,
        title: cleanLine(stop.title) || subjectOf(stop, facts).slice(0, MAX_TITLE),
        text: cleanText(stop.text),
      })),
  }
}

/** What the player needs of a stop. The place is the atlas's own word for it. */
export function playableStop(stop: ReaderStop, facts: Facts): TourStop {
  const figure = stop.entityId ? facts.packs.get(stop.pack)?.figures.get(stop.entityId) : undefined
  const { text, title, ...view } = stop
  return {
    ...view,
    title: title || subjectOf(stop, facts),
    narration: text,
    locationLabel: `${figure?.place ?? subjectOf(stop, facts)}, ${formatYear(stop.year)}`,
  }
}
