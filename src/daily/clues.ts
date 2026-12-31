import type { Entity, Pack, Tradition } from '../data/schemas'
import { BLANK, nameParts, redact } from './redact'
import type { Clue } from './puzzle'
import { centuryWords } from './words'

/**
 * What the reader is told, and when.
 *
 * **The name is withheld, and never asked for.** The question is where and
 * when. Given the name, most days would be a memory test ("Aristotle, so
 * Greece") or a search box away from over; without it the reader has to look
 * at the picture and think about who made such a thing. Asking them to type
 * the name would be a second puzzle about spelling Nezahualcóyotl. So it is
 * the reward instead: the last thing on the page to appear.
 *
 * One clue to begin with and one more after each miss, from the most oblique
 * to the plainest. What somebody is known for comes before their tradition,
 * though the tradition is the shorter fact, because "Greek" is already an
 * answer to half the question and "patron of thieves and traders" is something
 * to think about. The last clue names the place and the century outright, so
 * nobody who keeps going leaves without having found it on the map.
 */
export function cluesFor(entity: Entity, pack: Pack): Clue[] {
  const names = namesOf(entity)
  const hide = (text: string) => redact(text, names)
  const [first, ...rest] = entity.ideas.map(hide).filter((idea) => idea !== BLANK)
  const traditions = entity.traditions
    .map((id) => pack.traditions.find((tradition) => tradition.id === id))
    .filter((tradition): tradition is Tradition => tradition !== undefined)

  return [
    { label: 'Known for', text: capital(first ?? hide(entity.blurb)) },
    ...(rest.length > 0 ? [{ label: 'Also known for', text: capital(rest.join('; ')) }] : []),
    ...(traditions.length > 0 ? [{ label: 'Tradition', text: listTraditions(traditions, hide) }] : []),
    ...(first ? [{ label: 'In short', text: hide(entity.blurb) }] : []),
    {
      label: 'Place and time',
      text: `${placeWords(hide(entity.place))}. ${capital(pack.spanLabel)} from ${centuryWords(entity.start)}.`,
    },
  ]
}

/** Every spelling of a figure the site itself uses. */
export function namesOf(entity: Entity): string[] {
  const article = decodeURIComponent(new URL(entity.wikipedia).pathname.split('/').pop() ?? '')
  // `Makara_(Hindu_mythology)`: what is in brackets says which one, not who.
  return nameParts([entity.name, entity.id, article.replace(/_/g, ' ').replace(/\(.*\)/, '')])
}

/** A school named after its founder says who they are, so its region has to do. */
function listTraditions(traditions: readonly Tradition[], hide: (text: string) => string): string {
  const labels = traditions.map(({ label }) => label).filter((label) => hide(label) === label)
  const regions = [...new Set(traditions.map(({ regionLabel }) => regionLabel))]
  return labels.length > 0 ? `${labels.join(', ')} (${regions.join(', ')})` : regions.join(', ')
}

/** Athens is Athena's in both senses, and a bare blank would be no clue at all. */
function placeWords(place: string): string {
  return place === BLANK ? 'A place that shares their name' : capital(place)
}

function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** "Lived for 62 years", "Attested for about 1,800 years". */
export function spanWords(entity: Pick<Entity, 'start' | 'end' | 'fuzzy'>, spanLabel: string): string {
  const years = entity.end - entity.start - (entity.start < 0 && entity.end > 0 ? 1 : 0)
  const rough = years >= 200 ? Math.round(years / 100) * 100 : years
  const about = entity.fuzzy || rough !== years ? 'about ' : ''
  return `${capital(spanLabel)} for ${about}${rough.toLocaleString('en')} years`
}
