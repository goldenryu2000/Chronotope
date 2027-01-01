import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MAX_STOPS, MAX_TEXT, MAX_TITLE, type ReaderTour } from './readerTour'
import { lengthNote } from './ShareTour'
import { fragmentFor, packTour, readAddress, unpackTour } from './tourLink'

const stop = {
  pack: 'philosophy', year: -380, entityId: 'plato' as string | null,
  camera: { center: [23.72, 37.98] as [number, number], zoom: 4.5 },
  layers: [] as string[], title: 'The Academy', text: 'A garden outside the walls.\n\nIt lasts.',
}
const tour: ReaderTour = {
  title: 'Gardens',
  stops: [stop, { ...stop, entityId: null, layers: ['silk-road'], year: 200, title: 'The road', text: '' }],
}

const link = async (value: ReaderTour, at = 1) => fragmentFor({ tour: await packTour(value), stop: at })
const url64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url')
/** What somebody writing their own link could put in one. */
const deflated = (wire: unknown) => `#1z.${url64(deflateRawSync(JSON.stringify(wire)))}.1`
const plain = (text: string) => `#1p.${url64(Buffer.from(text))}.1`
const wire = (change: (row: unknown[]) => void = () => {}) => {
  const row: unknown[] = ['philosophy', -380, 'plato', 23.7, 38, 4.5, [], 'A title', 'Words']
  change(row)
  return ['T', [row]]
}

afterEach(() => vi.unstubAllGlobals())

describe('a tour in a link', () => {
  it('comes back as it was sent', async () => {
    expect(await unpackTour(await link(tour))).toEqual(tour)
    expect(await unpackTour(deflated(wire()))).toMatchObject({ title: 'T', stops: [{ title: 'A title' }] })
  })

  it('is made only of characters a link may hold, and ends in none that apps leave out', async () => {
    expect(await link(tour, 2)).toMatch(/^#1[zp]\.[A-Za-z0-9_-]+\.2$/)
  })

  it('carries any script', async () => {
    const text = 'ἀρετή · नमस्ते · 庄子 · می‌خواهم · 👩‍👩‍👧 · "quotes" \\ <b>&amp;'
    const sent = { title: '道', stops: [{ ...stop, text }] }
    expect(await unpackTour(await link(sent))).toEqual(sent)
  })

  it('is written and read without compression where there is none', async () => {
    vi.stubGlobal('CompressionStream', undefined)
    const sent = await link(tour)
    expect(sent).toMatch(/^#1p\./)
    vi.stubGlobal('DecompressionStream', undefined)
    expect(await unpackTour(sent)).toEqual(tour)
  })

  it('says so where a packed one cannot be unpacked', async () => {
    const sent = await link({ ...tour, stops: [{ ...stop, text: 'word '.repeat(50).trim() }] })
    expect(sent).toMatch(/^#1z\./)
    vi.stubGlobal('DecompressionStream', undefined)
    expect(await unpackTour(sent)).toBe('browser')
  })

  it('always fits, whatever fills it', async () => {
    // Three bytes a character and nothing repeated, so there is nothing to compress.
    let at = 0x4e00
    const fill = (length: number) => Array.from({ length }, () => String.fromCharCode((at = at > 0x9f00 ? 0x4e00 : at + 7))).join('')
    const full: ReaderTour = {
      title: fill(MAX_TITLE),
      stops: Array.from({ length: MAX_STOPS }, () => ({
        ...stop, title: fill(MAX_TITLE), text: fill(MAX_TEXT),
        layers: Array.from({ length: MAX_STOPS }, (_, i) => `${'a'.repeat(38)}-${i}`),
      })),
    }
    expect(await unpackTour(await link(full))).toEqual(full)
    vi.stubGlobal('CompressionStream', undefined)
    expect(await unpackTour(await link(full))).toEqual(full)
  })
})

describe('the address', () => {
  it('names the tour apart from the stop', async () => {
    const [first, second] = [readAddress(await link(tour, 1)), readAddress(await link(tour, 2))]
    expect(first?.tour).toBe(second?.tour)
    expect([first?.stop, second?.stop]).toEqual([1, 2])
  })

  it('is refused when it is not one', () => {
    for (const hash of ['', '#', '#build', '#1z.abc', '#1z.abc.0', '#1z.abc.-1', '#1z.a b.1', '#1z.abc.1x', `#1z.${'a'.repeat(70_000)}.1`]) {
      expect(readAddress(hash), hash.slice(0, 20)).toBeNull()
    }
  })
})

describe('a link that is not right', () => {
  it('is missing, or from a later version', async () => {
    expect(await unpackTour('')).toBe('missing')
    expect(await unpackTour('#')).toBe('missing')
    expect(await unpackTour('#2z.abcd.1')).toBe('newer')
    expect(await unpackTour('#2q.something!else')).toBe('newer')
    expect(await unpackTour('#0z.abcd.1')).toBe('damaged')
  })

  it('is called incomplete wherever it was cut', async () => {
    const sent = await link(tour)
    for (let end = 2; end < sent.length; end += 1) {
      expect(await unpackTour(sent.slice(0, end)), String(end)).toBe('incomplete')
    }
  })

  it('never opens, and never throws, when its middle was changed', async () => {
    const sent = await link(tour)
    for (const middle of [sent.slice(4, 30), 'AAAA', '-_-_', 'a', '']) {
      expect(['damaged', 'incomplete']).toContain(await unpackTour(`#1z.${middle}.1`))
    }
    expect(await unpackTour(`#1p.${url64(new Uint8Array([0xff, 0xfe, 0x22]))}.1`)).toBe('damaged')
    expect(await unpackTour('#1q.abcd.1')).toBe('damaged')
  })

  it('is not a tour just because it is JSON', async () => {
    for (const text of ['null', '7', '{}', '[]', '["T"]', '["T",[]]', '["T",{}]', '[1,[]]', '["T",[[]]]', '{"__proto__":{"x":1}}', '['.repeat(20_000)]) {
      expect(await unpackTour(plain(text)), text.slice(0, 20)).toBe('damaged')
    }
  })

  it('is refused for any one value out of bounds', async () => {
    const bad: [number, unknown][] = [
      [0, '../x'], [0, 'A'], [0, 7], [1, 0], [1, 1.5], [1, 99_999], [1, '-380'], [1, null],
      [2, '<img>'], [2, ''], [2, 1], [3, 181], [3, null], [4, -91], [5, -1], [5, 23],
      [6, ['no spaces']], [6, 'silk-road'], [6, Array(13).fill('a')],
      [7, 'x'.repeat(MAX_TITLE + 1)], [7, null], [8, 'x'.repeat(MAX_TEXT + 1)], [8, {}],
    ]
    for (const [at, value] of bad) {
      expect(await unpackTour(deflated(wire((row) => { row[at] = value }))), `${at}: ${String(value).slice(0, 20)}`).toBe('damaged')
    }
    expect(await unpackTour(deflated(wire((row) => row.push('more'))))).toBe('damaged')
    expect(await unpackTour(plain(JSON.stringify(wire()).replace('23.7', '1e999')))).toBe('damaged')
    expect(await unpackTour(deflated(['T', Array(MAX_STOPS + 1).fill((wire()[1] as unknown[])[0])]))).toBe('damaged')
  })

  it('has its text made safe to read', async () => {
    const sly = 'Chrono\u202eepot\u202c\u0000\u200b\u2066x\u2069'
    const read = await unpackTour(deflated(wire((row) => {
      row[7] = `${sly}\nsecond line`
      row[8] = `<script>alert(1)</script>\r\n\n\n\n\n${sly}\ud800`
    })))
    expect(read).toMatchObject({ stops: [{
      title: 'Chronoepotx second line', text: '<script>alert(1)</script>\n\nChronoepotx',
    }] })
  })

  it('stops unpacking a bomb at the limit', async () => {
    const bomb = deflateRawSync(Buffer.alloc(40_000_000, 0x20))
    expect(bomb.length).toBeLessThan(48_000)
    let unpacked = 0
    const Real = globalThis.DecompressionStream
    vi.stubGlobal('DecompressionStream', class {
      writable: WritableStream
      readable: ReadableStream
      constructor(format: CompressionFormat) {
        const real = new Real(format)
        this.writable = real.writable
        this.readable = real.readable.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(piece, controller) {
            unpacked += piece.length
            controller.enqueue(piece)
          },
        }))
      }
    })
    expect(await unpackTour(`#1z.${url64(bomb)}.1`)).toBe('damaged')
    expect(unpacked).toBeGreaterThan(0)
    expect(unpacked).toBeLessThan(2_000_000)
  })

  it('is not even unpacked when it is too long', async () => {
    const unpack = vi.fn()
    vi.stubGlobal('DecompressionStream', unpack)
    expect(await unpackTour(`#1z.${'A'.repeat(70_000)}.1`)).toBe('damaged')
    expect(unpack).not.toHaveBeenCalled()
  })
})

describe('the note about a long link', () => {
  it('is only there when a chat would cut the link, and names which', () => {
    expect(lengthNote(2_000)).toBeNull()
    expect(lengthNote(2_700)).toContain('2,700 characters')
    expect(lengthNote(2_700)).not.toContain('Telegram')
    expect(lengthNote(5_200)).toContain('Telegram')
  })
})
