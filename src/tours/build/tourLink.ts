import { z } from 'zod'
import { ReaderTourSchema, type ReaderTour } from './readerTour'

/**
 * A whole tour, written into the part of a link after the `#`.
 *
 * Browsers keep that part to themselves. It is not in the request, so nobody's
 * words reach our server, its logs, or the site a reader goes to next.
 *
 *     #1z.<the tour>.3
 *      │└ how it is packed: z is deflate, p is plain
 *      └ which version of the format
 *                     └ the stop to open on
 *
 * The stop comes last so that it is also a seal. A link cut short in sending
 * has lost it, and can be called incomplete instead of merely wrong. It also
 * keeps the link from ending in `-` or `_`, which some apps leave out of one.
 *
 * Reading is a boundary with strangers on the other side: anyone can write a
 * link. It is measured before it is unpacked, unpacking stops at a limit
 * instead of trusting what the data says of itself, and what comes out is
 * either exactly a tour or refused.
 */
const VERSION = 1

/**
 * Room for the longest tour the limits allow with every character at its
 * widest, and about six times what a full one in English takes.
 */
const MAX_BYTES = 48 * 1024
const MAX_CHARS = Math.ceil((MAX_BYTES * 4) / 3)

const FRAGMENT = /^#(\d{1,3})([a-z])\.([A-Za-z0-9_-]+)\.([1-9]\d?)$/
/** The same, missing its end. */
const CUT = /^#\d{1,3}(?:[a-z](?:\.[A-Za-z0-9_-]*\.?)?)?$/

export interface TourAddress {
  /** All of it but the stop. Two links with the same one are the same tour. */
  tour: string
  stop: number
}

/** Why a link did not open. Each has its own sentence in `SharedTour`. */
export type LinkProblem = 'missing' | 'incomplete' | 'damaged' | 'newer' | 'browser'

export const fragmentFor = ({ tour, stop }: TourAddress) => `#${tour}.${stop}`

/** Which tour and stop a fragment names, without unpacking it. */
export function readAddress(hash: string): TourAddress | null {
  if (hash.length > MAX_CHARS + 16) return null
  const match = FRAGMENT.exec(hash)
  return match && { tour: `${match[1]}${match[2]}.${match[3]}`, stop: Number(match[4]) }
}

/*
 * The tour as it is packed: lists in a fixed order, no names. Names would cost
 * a few hundred characters of link and say nothing the version does not.
 */
const WireSchema = z.tuple([
  z.string(),
  z.array(z.tuple([
    z.string(), z.number(), z.union([z.string(), z.literal(0)]),
    z.number(), z.number(), z.number(),
    z.array(z.string()), z.string(), z.string(),
  ])),
])

export async function packTour(tour: ReaderTour): Promise<string> {
  const wire: z.infer<typeof WireSchema> = [tour.title, tour.stops.map((stop) => [
    stop.pack, stop.year, stop.entityId ?? 0,
    ...stop.camera.center, stop.camera.zoom,
    stop.layers, stop.title, stop.text,
  ])]
  const plain = new TextEncoder().encode(JSON.stringify(wire))
  const deflated = await through(plain, 'CompressionStream')
  return deflated && deflated.length < plain.length
    ? `${VERSION}z.${toBase64Url(deflated)}` : `${VERSION}p.${toBase64Url(plain)}`
}

export async function unpackTour(hash: string): Promise<ReaderTour | LinkProblem> {
  if (hash === '' || hash === '#') return 'missing'
  const version = Number(/^#(\d{1,3})[a-z]\./.exec(hash)?.[1] ?? VERSION)
  if (version > VERSION) return 'newer'

  const address = readAddress(hash)
  if (!address) return hash.length <= MAX_CHARS + 16 && CUT.test(hash) ? 'incomplete' : 'damaged'
  if (version !== VERSION) return 'damaged'

  const [packing, body] = address.tour.slice(1).split('.')
  if (packing !== 'z' && packing !== 'p') return 'damaged'
  try {
    let bytes: Uint8Array<ArrayBuffer> | null = fromBase64Url(body)
    if (packing === 'z') bytes = await through(bytes, 'DecompressionStream')
    if (!bytes) return 'browser'
    if (bytes.length > MAX_BYTES) return 'damaged'

    const [title, stops] = WireSchema.parse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)),
    )
    return ReaderTourSchema.extend({ stops: ReaderTourSchema.shape.stops.min(1) }).parse({
      title,
      stops: stops.map(([pack, year, entity, lng, lat, zoom, layers, name, text]) => ({
        pack, year, entityId: entity === 0 ? null : entity,
        camera: { center: [lng, lat], zoom }, layers, title: name, text,
      })),
    })
  } catch {
    return 'damaged'
  }
}

/**
 * Runs bytes through the browser's own deflate, or null where it has none.
 *
 * Read a piece at a time and given up on at the limit. A few hundred bytes can
 * be made to unpack into gigabytes, and whoever made them is not going to say.
 */
async function through(
  bytes: Uint8Array<ArrayBuffer>, kind: 'CompressionStream' | 'DecompressionStream',
): Promise<Uint8Array<ArrayBuffer> | null> {
  let stream: CompressionStream | DecompressionStream
  try {
    stream = new globalThis[kind]('deflate-raw')
  } catch {
    // Missing altogether, or older than the raw form.
    return null
  }

  const writer = stream.writable.getWriter()
  // A failure here surfaces in the read below, which is where it is caught.
  writer.write(bytes).catch(() => {})
  writer.close().catch(() => {})

  const reader = stream.readable.getReader()
  const pieces: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > MAX_BYTES) {
      reader.cancel().catch(() => {})
      throw new Error('unpacks to more than a tour can be')
    }
    pieces.push(value)
  }

  const whole = new Uint8Array(length)
  let at = 0
  for (const piece of pieces) {
    whole.set(piece, at)
    at += piece.length
  }
  return whole
}

function toBase64Url(bytes: Uint8Array): string {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const raw = atob(text.replaceAll('-', '+').replaceAll('_', '/'))
  return Uint8Array.from(raw, (letter) => letter.charCodeAt(0))
}
