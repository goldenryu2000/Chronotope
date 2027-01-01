import { Marker, type Map as MapLibreMap } from 'maplibre-gl'
import { measureInsets } from '../layout/measure'
import type { Rect } from '../layout/safeArea'
import { roomAround, viewportShare, type BBox } from '../lib/bbox'
import { APPROACH, offered, placeCaption } from './offer'

/**
 * A plate the reader can go into, as the map offers it.
 *
 * Deliberately says nothing about regions, parents or India: a rectangle, a
 * name, a line of prose and a destination is the whole of what the engine
 * needs to offer a way deeper (Rule 3). Which plate sits inside which is
 * decided in `src/read/regionKin.ts`, from a column in the database.
 */
export interface Invite {
  /** Stable across renders; the marker is keyed on it. */
  id: string
  /** The plate's name, set as a caption. */
  title: string
  /** The plate's own words for itself, one line. */
  subtitle: string
  bbox: BBox
  /** Where clicking goes. */
  href: string
}

/** What the map currently reads as its own extent. */
function viewOf(map: MapLibreMap): BBox {
  const bounds = map.getBounds()
  return [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
}

/** What a caption has to stay off: every pin and cluster, and the names they show. */
const MARKS = '.pin, .cluster, [data-label="show"] > .pin__label, [data-label="show"] > .cluster__label'

/** How long the figures on the map must hold still before the caption looks for room among them. */
const SETTLE_MS = 250

/**
 * Offers the plates inside this one, as the reader approaches them.
 *
 * **Nothing is drawn at rest.** The first design marked each plate with a
 * dashed rectangle and a boxed label, permanently: it put our clipping
 * geometry on the reader's map, competed with the historical borders that are
 * the only other lines there, and would have littered the world with one box
 * per region as more were added. It also made a claim it had no business
 * making, since a modern region's outline drawn over the year 1200 BCE is an
 * anachronism the rest of this project takes care to avoid.
 *
 * What replaces it is the gesture the reader already has. Zooming in is how
 * this atlas goes deeper, so when a plate becomes most of what somebody is
 * looking at, it says so: a caption, in type, no frame and no background,
 * reading its name over a hairline and an invitation under it. Then it fades
 * out again when they pull back. At world view the map is clean, and it stays
 * clean at whatever size the map opens: see `APPROACH` in offer.ts.
 *
 * One plate at a time, and standing where no figure does, which is looked for
 * when the map comes to rest. Between times the caption is pinned to the land
 * like everything else on the map.
 *
 * It is a caption rather than a label for a reason worth keeping: a label
 * saying "India" over a map of 1200 BCE asserts something false, where "open
 * the closer atlas" is plainly the atlas talking about itself.
 *
 * This is one of two ways in, and the quieter one. The other is the menu on
 * the region's title (`src/atlas/RegionMenu.tsx`), which is always there, does
 * not need to be discovered by zooming, and scales to as many plates as there
 * ever are. This one is the reward for curiosity; that one is the map of the
 * maps.
 */
export class Invitations {
  private readonly markers = new Map<string, Marker>()
  /** The plate on offer. */
  private shown: string | null = null
  private invites: readonly Invite[] = []
  private frame = 0
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly map: MapLibreMap,
    private readonly onEnter: (href: string) => void,
    /** The zoom the map opens at, which is not an approach to anything. */
    private readonly resting: number,
  ) {
    this.map.on('move', this.schedule)
    this.map.on('moveend', this.settle)
  }

  /** Replaces whatever is offered. Cheap to call repeatedly. */
  update(invites: readonly Invite[]): void {
    const wanted = new Set(invites.map((invite) => invite.id))
    for (const [id, marker] of this.markers) {
      if (wanted.has(id)) continue
      marker.remove()
      this.markers.delete(id)
      if (this.shown === id) this.shown = null
    }
    this.invites = invites
    this.place()
  }

  private schedule = () => {
    if (this.frame) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      this.place()
    })
  }

  /**
   * Finds the caption room again once the map, or who is on it, holds still.
   *
   * Not on every frame: it measures every mark on the map, and a caption that
   * dodged pins all the way through a pan would be the most restless thing on
   * the screen.
   */
  settle = () => {
    clearTimeout(this.timer)
    if (this.invites.length === 0) return
    this.timer = setTimeout(() => this.stand(), SETTLE_MS)
  }

  private place(): void {
    if (this.invites.length === 0) return
    const view = viewOf(this.map)
    const shares = this.invites.map(({ id, bbox }) => ({
      id, share: viewportShare(bbox, view), room: roomAround(bbox, view),
    }))
    const next = offered(shares, this.shown, this.map.getZoom() >= this.resting + APPROACH)

    for (const invite of this.invites) {
      let marker = this.markers.get(invite.id)
      if (!marker) {
        marker = new Marker({ element: this.createSlot(invite), anchor: 'center' })
          .setLngLat([invite.bbox[0], invite.bbox[3]])
          .addTo(this.map)
        this.markers.set(invite.id, marker)
      }

      const caption = marker.getElement().firstElementChild as HTMLAnchorElement
      this.writeCaption(caption, invite)

      const now = invite.id === next
      if (now === (caption.dataset.shown === 'true')) continue
      caption.dataset.shown = String(now)
      // Out of the tab order and out of the accessibility tree while it is
      // not on offer: a faded-out link is still a link to a screen reader.
      caption.setAttribute('aria-hidden', String(!now))
      caption.tabIndex = now ? 0 : -1
    }

    const arrived = next !== null && next !== this.shown
    this.shown = next
    if (arrived) this.stand(true)
  }

  /** Puts the caption on offer where it can be read. */
  private stand(afresh = false): void {
    const invite = this.invites.find(({ id }) => id === this.shown)
    const marker = invite && this.markers.get(invite.id)
    if (!invite || !marker) return

    const canvas = this.map.getContainer().getBoundingClientRect()
    const { viewport, insets } = measureInsets({ half: null })
    const [west, south, east, north] = invite.bbox
    const nw = this.map.project([west, north])
    const se = this.map.project([east, south])
    // The part of the plate on screen with nothing over it, in the map's pixels.
    const area: Rect = {
      left: Math.max(nw.x, insets.left - canvas.left),
      top: Math.max(nw.y, insets.top - canvas.top),
      right: Math.min(se.x, viewport.width - insets.right - canvas.left),
      bottom: Math.min(se.y, viewport.height - insets.bottom - canvas.top),
    }
    if (area.right <= area.left || area.bottom <= area.top) return

    const marks = [...this.map.getContainer().querySelectorAll(MARKS)].map((mark): Rect => {
      const { left, top, right, bottom } = mark.getBoundingClientRect()
      return { left: left - canvas.left, top: top - canvas.top, right: right - canvas.left, bottom: bottom - canvas.top }
    })
    const caption = marker.getElement().firstElementChild as HTMLElement
    const size = { width: caption.offsetWidth, height: caption.offsetHeight }
    const at = placeCaption(area, size, marks, afresh ? undefined : this.map.project(marker.getLngLat()))
    marker.setLngLat(this.map.unproject([at.x, at.y]))
  }

  /** The parts that can change without the plate moving. */
  private writeCaption(element: HTMLAnchorElement, invite: Invite): void {
    element.href = invite.href
    const name = element.querySelector('.invite__name')
    if (name) name.textContent = invite.title
    const hint = element.querySelector('.invite__hint')
    if (hint) hint.textContent = invite.subtitle
    element.setAttribute('aria-label', `Open the closer atlas of ${invite.title}: ${invite.subtitle}`)
  }

  /**
   * The marker element, and the caption inside it.
   *
   * Two elements rather than one, and not for layout. MapLibre's `Marker`
   * writes `style.opacity` straight onto the element it was handed, from
   * `_updateOpacity`, on every move -- so a stylesheet cannot fade the marker
   * itself, and an inline opacity written here would be overwritten on the
   * next pan. The marker element is therefore left entirely to MapLibre and
   * everything this class styles lives one level in, where nothing else
   * writes.
   *
   * The slot is transparent to the pointer whatever it holds, so a caption
   * that is not on offer can never swallow a drag on the map.
   */
  private createSlot(invite: Invite): HTMLDivElement {
    const slot = document.createElement('div')
    slot.className = 'invite-slot'
    slot.append(this.createCaption(invite))
    return slot
  }

  private createCaption(invite: Invite): HTMLAnchorElement {
    const element = document.createElement('a')
    element.className = 'invite'
    element.dataset.invite = invite.id
    element.dataset.shown = 'false'
    element.setAttribute('aria-hidden', 'true')
    element.tabIndex = -1

    const name = document.createElement('span')
    name.className = 'invite__name'

    const rule = document.createElement('span')
    rule.className = 'invite__rule'
    rule.setAttribute('aria-hidden', 'true')

    const action = document.createElement('span')
    action.className = 'invite__action'
    action.textContent = 'Open the closer atlas'

    const hint = document.createElement('span')
    hint.className = 'invite__hint'

    element.append(name, rule, action, hint)

    element.addEventListener('click', (event) => {
      // A real href, so a modifier click opens a tab and a crawler can follow
      // it, but an ordinary click is handed to the router rather than
      // reloading the document.
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      // Read off the element rather than closed over, so a handler bound when
      // the caption was created still sends the reader where it now says.
      this.onEnter(element.getAttribute('href') as string)
    })

    return element
  }

  destroy(): void {
    if (this.frame) cancelAnimationFrame(this.frame)
    clearTimeout(this.timer)
    this.map.off('move', this.schedule)
    this.map.off('moveend', this.settle)
    for (const marker of this.markers.values()) marker.remove()
    this.markers.clear()
    this.shown = null
    this.invites = []
  }
}
