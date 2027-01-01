import { mappedYear, type BorderYears } from '../map/borderFilter'
import { formatYear } from '../lib/year'

/** One territory drawn over the point, for the years the archive gives it. */
export interface Holding {
  /** Empty where the source drew a shape and named nobody. */
  name: string
  /** Whom the source says it was subject to. Empty for nobody, or not said. */
  subjectTo: string
  /** Valid from this year until just before `to`, as the archive stores it. */
  from: number
  to: number
}

/** Whom a holder answered to, and the first and last map that says so. */
export interface Subjection {
  to: string
  first: number
  last: number
}

/**
 * A run of maps that all say the same of the point.
 *
 * `first` and `last` are the maps themselves, never the year of a change. All
 * the source can say of a change is that it fell between two of its maps.
 */
export interface Stretch {
  /** `unnamed`: a shape with no name on it. `blank`: no shape at all. */
  kind: 'held' | 'unnamed' | 'blank'
  /** More than one where the source draws territories over each other. */
  names: string[]
  subject: Subjection[]
  first: number
  last: number
  /** Whether nothing earlier, or nothing later, was ever drawn. */
  opens: boolean
  closes: boolean
}

/** Every year the source has a map of, in order. */
export function mapYears(
  years: BorderYears | undefined, changes: readonly number[] | undefined,
): number[] {
  if (!years) return []
  // A plate where nothing moved on the last map does not list it as a change.
  const all = new Set([years.first, ...(changes ?? []), years.last])
  return [...all].filter((year) => year >= years.first && year <= years.last).sort((a, b) => a - b)
}

const distinct = (words: string[]) => [...new Set(words)].sort((a, b) => a.localeCompare(b, 'en'))

/**
 * Who held the point, map by map, with neighbours that agree made one.
 *
 * Only neighbours. A holder who comes back is a second entry, because the maps
 * in between say somebody else was there. Unnamed ground beside named ground is
 * dropped from the same map (they overlap, and one of them has an answer), but
 * a map with nothing else to say is an entry of its own and never bridged.
 */
export function sequenceAt(holdings: readonly Holding[], maps: readonly number[]): Stretch[] {
  const stretches: Stretch[] = []

  maps.forEach((year, index) => {
    const drawn = holdings.filter((item) => item.from <= year && item.to > year)
    const names = distinct(drawn.map((item) => item.name).filter(Boolean))
    const kind = names.length > 0 ? 'held' : drawn.length > 0 ? 'unnamed' : 'blank'
    // Half the source's subjects are the holder over again.
    const over = distinct(
      drawn.map((item) => item.subjectTo).filter((name) => name && !names.includes(name)),
    ).join(', ')

    let current = stretches.at(-1)
    if (!current || current.kind !== kind || current.names.join('\n') !== names.join('\n')) {
      current = { kind, names, subject: [], first: year, last: year, opens: index === 0, closes: false }
      stretches.push(current)
    }

    const answered = current.subject.at(-1)
    if (kind === 'held' && over) {
      const unbroken = answered?.to === over && answered.last === maps[index - 1]
      if (unbroken) answered.last = year
      else current.subject.push({ to: over, first: year, last: year })
    }

    current.last = year
    current.closes = index === maps.length - 1
  })

  return stretches
}

/** The stretch a year's borders are drawn from, which beyond the maps is the nearest. */
export function stretchAt(
  stretches: readonly Stretch[], year: number, years: BorderYears | undefined,
): number {
  const drawn = mappedYear(year, years)
  return stretches.findLastIndex((stretch) => stretch.first <= drawn)
}

const LIST = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })

export function titleOf({ kind, names }: Stretch): string {
  if (kind === 'unnamed') return 'Drawn, but not named'
  if (kind === 'blank') return 'Nothing drawn here'
  return LIST.format(names)
}

/** The maps a stretch rests on, worded so that neither end reads as the year of a change. */
export function datesOf({ first, last, opens, closes }: Stretch): string {
  if (opens && closes) return `On every map, ${formatYear(first)} to ${formatYear(last)}`
  if (first === last) {
    if (opens) return `On the first map, ${formatYear(first)}`
    if (closes) return `On the last map, ${formatYear(first)}`
    return `On the map of ${formatYear(first)} only`
  }
  if (opens) return `On the first map, ${formatYear(first)}, and still in ${formatYear(last)}`
  return `By ${formatYear(first)}, and still in ${formatYear(last)}${closes ? ', the last map' : ''}`
}

/** Whom the holder was subject to, with the maps that say so when not all of them do. */
export function subjectOf({ subject, first, last }: Stretch): string | null {
  if (subject.length === 0) return null
  if (subject.length === 1 && subject[0].first === first && subject[0].last === last) {
    return `subject to ${subject[0].to}`
  }
  return `subject ${subject.map((run) => (run.first === run.last
    ? `to ${run.to} on the map of ${formatYear(run.first)}`
    : `to ${run.to} on the maps of ${formatYear(run.first)} to ${formatYear(run.last)}`)).join('; ')}`
}

/** Said once for the point, when some of its maps had to be read from the shore. */
export function ashoreOf({ maps, km }: { maps: number; km: number }, of: number): string {
  const away = `${maps > 1 ? 'up to ' : ''}${Math.max(1, Math.round(km))} km away`
  return `On ${maps === of ? 'every map' : `${maps} of ${of} maps`}, read from the nearest shore, ${away}.`
}
