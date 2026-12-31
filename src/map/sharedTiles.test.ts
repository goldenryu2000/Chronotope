import { describe, expect, it, vi } from 'vitest'
import { sharedTiles } from './sharedTiles'

/** A loader that answers when told to, and remembers what it was asked. */
function loader() {
  const calls: { signal: AbortSignal; answer: (bytes: number[]) => void }[] = []
  const load = vi.fn((_request: unknown, { signal }: AbortController) =>
    new Promise<{ data: Uint8Array }>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('gone', 'AbortError')))
      calls.push({ signal, answer: (bytes) => resolve({ data: new Uint8Array(bytes) }) })
    }))
  return { load, calls }
}

const TILE = { url: 'pmtiles://world/3/4/2', type: 'arrayBuffer' as const }

describe('sharedTiles', () => {
  it('asks once for two maps and gives each its own bytes', async () => {
    const { load, calls } = loader()
    const tiles = sharedTiles(load)
    const both = [tiles(TILE, new AbortController()), tiles(TILE, new AbortController())]
    calls[0].answer([1, 2, 3])
    const [a, b] = await Promise.all(both)

    expect(load).toHaveBeenCalledTimes(1)
    expect(a.data).toEqual(new Uint8Array([1, 2, 3]))
    expect((a.data as Uint8Array).buffer).not.toBe((b.data as Uint8Array).buffer)
  })

  it('lets one map go without taking the tile from the other', async () => {
    const { load, calls } = loader()
    const tiles = sharedTiles(load)
    const leaving = new AbortController()
    const left = tiles(TILE, leaving)
    const kept = tiles(TILE, new AbortController())
    leaving.abort()

    await expect(left).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls[0].signal.aborted).toBe(false)
    calls[0].answer([7])
    expect((await kept).data).toEqual(new Uint8Array([7]))
  })

  it('drops the request once nobody waits, and starts afresh after', async () => {
    const { load, calls } = loader()
    const tiles = sharedTiles(load)
    const only = new AbortController()
    const gone = tiles(TILE, only)
    only.abort()
    await expect(gone).rejects.toMatchObject({ name: 'AbortError' })
    expect(calls[0].signal.aborted).toBe(true)

    const again = tiles(TILE, new AbortController())
    calls[1].answer([9])
    expect((await again).data).toEqual(new Uint8Array([9]))
  })
})
