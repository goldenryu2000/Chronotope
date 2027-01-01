import { afterEach, describe, expect, it, vi } from 'vitest'
import { answersIn, readGround, tileUnder, type GroundSource } from './readGround'
import { loadTile } from '../map/archive'
import { tileOf } from '../tiles/archive'

vi.mock('../map/archive', () => ({ loadTile: vi.fn() }))
const load = vi.mocked(loadTile)
afterEach(() => { load.mockReset() })

/** Just enough of the vector tile format to write one square with some attributes. */
const varint = (n: number): number[] => (n < 128 ? [n] : [(n & 127) | 128, ...varint(n >>> 7)])
const field = (id: number, body: number[]) => [...varint(id * 8 + 2), ...varint(body.length), ...body]
const text = (s: string) => [...new TextEncoder().encode(s)]
const zig = (n: number) => varint(n < 0 ? -n * 2 - 1 : n * 2)
function tile(rows: Record<string, string | number>[], [low, high] = [1000, 3000]): Uint8Array {
  const keys: string[] = []
  const values: number[][] = []
  const size = high - low
  const square = [
    9, ...zig(low), ...zig(low), 26, ...zig(size), 0, 0, ...zig(size), ...zig(-size), 0, 15,
  ]
  const features = rows.map((row) => {
    const tags = Object.entries(row).flatMap(([key, value]) => {
      if (!keys.includes(key)) keys.push(key)
      values.push(typeof value === 'string' ? field(1, text(value)) : [6 * 8, ...zig(value)])
      return [...varint(keys.indexOf(key)), ...varint(values.length - 1)]
    })
    return field(2, [...field(2, tags), 3 * 8, 3, ...field(4, square)])
  })
  return new Uint8Array(field(3, [
    15 * 8, 2, ...field(1, text('borders')), ...features.flat(),
    ...keys.flatMap((key) => field(3, text(key))), ...values.flatMap((value) => field(4, value)),
    ...[5 * 8, ...varint(4096)],
  ]))
}

describe('tileUnder', () => {
  it.each([[48.21, 16.37], [-13.52, -71.98], [0, 0], [84.9, -180]])('finds the tile of %s, %s', (lat, lng) => {
    const { x, y, u, v } = tileUnder({ lat, lng }, 6)
    expect({ x, y }).toEqual(tileOf(lng, lat, 6))
    expect(Math.min(u, v)).toBeGreaterThanOrEqual(0)
    expect(Math.max(u, v)).toBeLessThan(1)
  })

  it('keeps the far side of the date line on the map', () => {
    expect(tileUnder({ lat: 0, lng: 180 }, 6)).toMatchObject({ x: 63, u: 1 })
  })
})

describe('readGround', () => {
  // Tile 32/32 at zoom 6, whose near corner is 0, 0.
  const inside = { lat: -2.8, lng: 2.8 }
  const source = (url: string, maps = [-100]): GroundSource =>
    ({ url, zoom: 6, years: { first: maps[0], last: maps.at(-1)! }, maps, bounds: [-180, -85, 180, 85] })
  const row = { name: 'Rome', subject_to: '', valid_from: -100, valid_to: 100 }

  it('reads the closest tile, once, and every year of it', async () => {
    load.mockResolvedValue({ data: tile([row, { ...row, name: '', valid_from: 100, valid_to: 300 }]) })
    const answer = await readGround(source('/a.pmtiles'), inside)
    expect(answer).toEqual({
      holdings: [
        { name: 'Rome', subjectTo: '', from: -100, to: 100 },
        { name: '', subjectTo: '', from: 100, to: 300 },
      ],
      ashore: null,
    })
    expect([-101, -100, 299, 300].map((year) => answersIn(answer, year))).toEqual([false, true, true, false])
    await readGround(source('/a.pmtiles'), { ...inside })
    expect(load).toHaveBeenCalledTimes(1)
    expect(load.mock.calls[0][0].url).toBe('pmtiles:///a.pmtiles/6/32/32')
  })

  it('finds nobody outside every shape, or in a tile the archive never cut', async () => {
    load.mockResolvedValue({ data: tile([row]) })
    expect(await readGround(source('/b.pmtiles'), { lat: -0.1, lng: 0.1 })).toEqual({ holdings: [], ashore: null })
    load.mockResolvedValue({ data: new Uint8Array() })
    expect(await readGround(source('/b.pmtiles'), { lat: -30, lng: 0.1 })).toEqual({ holdings: [], ashore: null })
  })

  it('drops a row whose years are not years, and cuts an absurd name', async () => {
    load.mockResolvedValue({
      data: tile([{ ...row, valid_from: 'soon' }, { ...row, name: 'x'.repeat(5000) }]),
    })
    const answer = await readGround(source('/c.pmtiles'), inside)
    expect(answer.holdings).toHaveLength(1)
    expect(answer.holdings[0].name).toHaveLength(200)
  })

  it('asks again after a failure', async () => {
    load.mockRejectedValueOnce(new Error('offline'))
    await expect(readGround(source('/d.pmtiles'), inside)).rejects.toThrow('offline')
    load.mockResolvedValue({ data: tile([row]) })
    expect(await readGround(source('/d.pmtiles'), inside)).toMatchObject({ holdings: [{ name: 'Rome' }] })
  })

  it('reads the nearest shore from the tile next door, in kilometres on the ground', async () => {
    // At 60 north a tile is half as wide as at the equator: 313 km. The land
    // begins at the near edge of tile 33, and the point is 0.05 degrees, 2.8 km, short of it.
    load.mockImplementation(async ({ url }) => ({
      data: url.includes('/33/') ? tile([row, { ...row, valid_from: 100, valid_to: 200 }], [0, 4096]) : new Uint8Array(),
    }))
    const answer = await readGround(source('/e.pmtiles', [-100, 100]), { lat: 60, lng: 5.57 })
    expect(answer.holdings).toEqual([
      { name: 'Rome', subjectTo: '', from: -100, to: 100 }, { name: 'Rome', subjectTo: '', from: 100, to: 101 },
    ])
    expect(answer.ashore?.maps).toBe(2)
    expect(answer.ashore?.km).toBeCloseTo((5.625 - 5.57) * 111.19 * 0.5, 1)
  })

  it('looks across the date line', async () => {
    load.mockImplementation(async ({ url }) => ({
      data: url.includes('/0/') ? tile([row], [0, 4096]) : new Uint8Array(),
    }))
    const answer = await readGround(source('/f.pmtiles'), { lat: -2.8, lng: 179.97 })
    expect(answer.ashore).toMatchObject({ maps: 1 })
    expect(load.mock.calls.every(([{ url }]) => /\/6\/(63|0|62)\/\d+$/.test(url))).toBe(true)
  })

  it('asks for no other tile where every map draws the point', async () => {
    load.mockResolvedValue({ data: tile([row]) })
    await readGround(source('/g.pmtiles'), { lat: -4.2, lng: 1.45 })
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('fails whole when a tile beside it does, rather than half answering', async () => {
    load.mockImplementation(async ({ url }) => {
      if (url.includes('/33/')) throw new Error('offline')
      return { data: new Uint8Array() }
    })
    await expect(readGround(source('/h.pmtiles'), { lat: 60, lng: 5.57 })).rejects.toThrow('offline')
  })
})
