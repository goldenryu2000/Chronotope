import { Marker, type GeoJSONSource, type Map as MapLibreMap } from 'maplibre-gl'
import type { Feature, FeatureCollection } from 'geojson'
import { legsOf, partOf, type Leg } from '../lives/journey'
import type { Life } from '../lives/schema'
import { prefersReducedMotion } from '../lib/motion'
import { token } from '../theme/themes'

const SOURCE = 'life-route'
const HALO = 'life-route-halo'
const SURE = 'life-route-sure'
const UNSURE = 'life-route-unsure'
const LINES = [HALO, SURE, UNSURE]

/** How long a leg takes to draw. About as long as the camera takes to get there. */
const TRAVEL_MS = 1100

/**
 * The colours, read from the theme (Rule 1).
 *
 * The pin's own colour, because the route is the pin's: it is the same person,
 * somewhere else. The halo is the one map names stand on, so the line reads
 * over a border as well as it does over open land.
 */
const PAINT: [layer: string, name: string][] = [
  [HALO, '--map-label-halo'],
  [SURE, '--map-pin'],
  [UNSURE, '--map-pin'],
]

/**
 * A journey as the map draws it: the road so far, and where the reader is on it.
 *
 * Only the road so far. The stages to come are not hinted at, because where
 * someone goes next is what the reader is there to find out.
 *
 * A leg to or from a stage that is only tradition, or is disputed, is dotted.
 * The card says so in words whenever one is on screen, since a dash pattern
 * explains nothing by itself.
 */
export class LifeRoute {
  private legs: Leg[] = []
  private life: Life | null = null
  private index = -1
  private frame = 0
  private markers: Marker[] = []

  constructor(
    private readonly map: MapLibreMap,
    private readonly onStage: (index: number) => void,
  ) {}

  show(life: Life, index: number): void {
    if (life === this.life && index === this.index) return
    const onward = life === this.life && index === this.index + 1
    if (life !== this.life) this.legs = legsOf(life)
    this.life = life
    this.index = index

    this.addLines()
    this.drawStops(life, index)
    cancelAnimationFrame(this.frame)
    if (onward && !prefersReducedMotion()) this.travel(performance.now())
    else this.draw(1)
  }

  repaint(): void {
    for (const [layer, name] of PAINT) {
      if (this.map.getLayer(layer)) this.map.setPaintProperty(layer, 'line-color', token(name))
    }
  }

  clear(): void {
    cancelAnimationFrame(this.frame)
    for (const marker of this.markers) marker.remove()
    this.markers = []
    this.life = null
    this.index = -1
    // A map being torn down has no style left to take anything out of.
    if (!this.map.style) return
    for (const layer of LINES) if (this.map.getLayer(layer)) this.map.removeLayer(layer)
    if (this.map.getSource(SOURCE)) this.map.removeSource(SOURCE)
  }

  private travel(started: number): void {
    this.frame = requestAnimationFrame((now) => {
      const share = Math.max(0, Math.min(1, (now - started) / TRAVEL_MS))
      // Eased the way a camera is, slow at both ends.
      this.draw(share * share * (3 - 2 * share))
      if (share < 1) this.travel(started)
    })
  }

  /** Every leg travelled, the newest of them drawn as far as `share`. */
  private draw(share: number): void {
    const travelled = this.legs.slice(0, this.index)
    const data: FeatureCollection = {
      type: 'FeatureCollection',
      features: travelled.map((leg, position): Feature => {
        const current = position === travelled.length - 1
        return {
          type: 'Feature',
          properties: { sure: leg.sure, current },
          geometry: { type: 'LineString', coordinates: current ? partOf(leg.path, share) : leg.path },
        }
      }),
    }
    this.map.getSource<GeoJSONSource>(SOURCE)?.setData(data)
  }

  private addLines(): void {
    if (!this.map.getSource(SOURCE)) {
      this.map.addSource(SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    }
    for (const id of LINES) {
      if (this.map.getLayer(id)) {
        // A historical layer lit since the last stage was added on top.
        this.map.moveLayer(id)
        continue
      }
      this.map.addLayer({
        id,
        type: 'line',
        source: SOURCE,
        ...(id === HALO ? {} : { filter: ['==', ['get', 'sure'], id === SURE] }),
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-width': id === HALO ? 5.5 : 2.5,
          'line-opacity': id === HALO
            ? ['case', ['get', 'current'], 0.75, 0.4]
            : ['case', ['get', 'current'], 1, 0.6],
          ...(id === UNSURE ? { 'line-dasharray': [0.1, 2.2] } : {}),
        },
      })
    }
    this.repaint()
  }

  /**
   * A mark on every place reached, once however often it was returned to.
   *
   * Pressing one goes to the latest stage there. They are kept out of the tab
   * order: the card lists every stage as a button already, and a second set
   * scattered over the map would be the same controls in a worse order.
   */
  private drawStops(life: Life, index: number): void {
    for (const marker of this.markers) marker.remove()
    const places = new Map<string, number>()
    life.stages.slice(0, index + 1).forEach((stage, position) => {
      places.set(`${stage.lng},${stage.lat}`, position)
    })

    this.markers = [...places.values()].map((position) => {
      const stage = life.stages[position]
      const element = document.createElement('button')
      element.type = 'button'
      element.tabIndex = -1
      element.className = 'life-stop'
      element.dataset.current = String(position === index)
      element.dataset.sure = String(stage.certainty === 'attested')
      // The name goes on the side the road did not come from.
      const from = life.stages[position - 1]
      element.dataset.side = from && from.lat < stage.lat ? 'above' : 'below'
      element.setAttribute('aria-label', `Stage ${position + 1}: ${stage.place}`)

      const dot = document.createElement('span')
      dot.className = 'life-stop__dot'
      const label = document.createElement('span')
      label.className = 'life-stop__label'
      label.textContent = stage.place
      element.append(dot, label)

      element.addEventListener('click', (event) => {
        event.stopPropagation()
        this.onStage(position)
      })
      return new Marker({ element, anchor: 'center' }).setLngLat([stage.lng, stage.lat]).addTo(this.map)
    })
  }
}
