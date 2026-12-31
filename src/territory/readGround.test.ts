import { afterEach, describe, expect, it, vi } from 'vitest'
import { covers, readGround, tileUnder } from './readGround'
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

it('leaves out a hole, and counts an island in it', () => {
  const box = (a: number, b: number) => [{ x: a, y: a }, { x: b, y: a }, { x: b, y: b }, { x: a, y: b }, { x: a, y: a }]
  const rings = [box(0, 100), box(20, 80), box(40, 60)]
  expect([10, 30, 50, 90, 110].map((at) => covers(rings, at, at))).toEqual([true, false, true, true, false])
})

describe('readGround', () => {
  // Tile 32/32 at zoom 6, whose near corner is 0, 0.
  const inside = { lat: -2.8, lng: 2.8 }
  const row = { name: 'Rome', subject_to: '', valid_from: -100, valid_to: 100 }

  it('reads the closest tile, once, and every year of it', async () => {
    load.mockResolvedValue({ data: tile([row, { ...row, name: '', valid_from: 100, valid_to: 300 }]) })
    const answer = await readGround('/a.pmtiles', 6, inside)
    expect(answer).toEqual([
      { name: 'Rome', subjectTo: '', from: -100, to: 100 },
      { name: '', subjectTo: '', from: 100, to: 300 },
    ])
    await readGround('/a.pmtiles', 6, { ...inside })
    expect(load).toHaveBeenCalledTimes(1)
    expect(load.mock.calls[0][0].url).toBe('pmtiles:///a.pmtiles/6/32/32')
  })

  it('finds nobody outside every shape, or in a tile the archive never cut', async () => {
    load.mockResolvedValue({ data: tile([row]) })
    expect(await readGround('/b.pmtiles', 6, { lat: -0.1, lng: 0.1 })).toEqual([])
    load.mockResolvedValue({ data: new Uint8Array() })
    expect(await readGround('/b.pmtiles', 6, { lat: -30, lng: 0.1 })).toEqual([])
  })

  it('drops a row whose years are not years, and cuts an absurd name', async () => {
    load.mockResolvedValue({
      data: tile([{ ...row, valid_from: 'soon' }, { ...row, name: 'x'.repeat(5000) }]),
    })
    const answer = await readGround('/c.pmtiles', 6, inside)
    expect(answer).toHaveLength(1)
    expect(answer[0].name).toHaveLength(200)
  })

  it('asks again after a failure', async () => {
    load.mockRejectedValueOnce(new Error('offline'))
    await expect(readGround('/d.pmtiles', 6, inside)).rejects.toThrow('offline')
    load.mockResolvedValue({ data: tile([row]) })
    expect(await readGround('/d.pmtiles', 6, inside)).toHaveLength(1)
  })
})
