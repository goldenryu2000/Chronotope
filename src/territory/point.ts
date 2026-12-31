/** A place on the ground, to the hundredth of a degree. */
export interface GroundPoint {
  lat: number
  lng: number
}

/** The map is Web Mercator, which has no ground beyond this. */
const MAX_LAT = 85

/** Two plain decimals and a comma, as maps are usually quoted: latitude first. */
const POINT = /^(-?\d{1,2}(?:\.\d{1,6})?),(-?\d{1,3}(?:\.\d{1,6})?)$/

/** Never "-0", which would write a second address for the same place. */
const hundredth = (value: number) => Math.round(value * 100) / 100 || 0

/**
 * The point a press is taken to mean.
 *
 * A hundredth of a degree is about a kilometre, which is a pixel at the closest
 * the world plate goes and far finer than a frontier drawn from memory. It is
 * rounded before anything is looked up, not after, so a reloaded address asks
 * exactly the question the press did.
 */
export function groundPoint(lat: number, lng: number): GroundPoint | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  const point = { lat: hundredth(lat), lng: hundredth(lng) }
  return Math.abs(point.lat) <= MAX_LAT && Math.abs(point.lng) <= 180 ? point : null
}

/** `48.21,16.37` as a point, or null for anything that is not quite that. */
export function parsePoint(text: string | null): GroundPoint | null {
  const match = text === null ? null : POINT.exec(text)
  return match ? groundPoint(Number(match[1]), Number(match[2])) : null
}

export const writePoint = ({ lat, lng }: GroundPoint): string => `${lat},${lng}`

export const samePoint = (a: GroundPoint | null | undefined, b: GroundPoint | null | undefined): boolean =>
  a?.lat === b?.lat && a?.lng === b?.lng

/** As a reader writes it: 48.21° N, 16.37° E. */
export function formatPoint({ lat, lng }: GroundPoint): string {
  return `${Math.abs(lat)}° ${lat < 0 ? 'S' : 'N'}, ${Math.abs(lng)}° ${lng < 0 ? 'W' : 'E'}`
}
