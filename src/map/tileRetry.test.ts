import { describe, expect, it, vi } from 'vitest'
import { retryOnce } from './tileRetry'

const request = { url: 'pmtiles://x/0/0/0' }

describe('retryOnce', () => {
  it('asks again after a failure, and once only', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('empty')).mockResolvedValue({ data: 1 })
    await expect(retryOnce(load)(request, new AbortController())).resolves.toEqual({ data: 1 })
    expect(load).toHaveBeenCalledTimes(2)

    const dead = vi.fn().mockRejectedValue(new Error('gone'))
    await expect(retryOnce(dead)(request, new AbortController())).rejects.toThrow('gone')
    expect(dead).toHaveBeenCalledTimes(2)
  })

  it('does not ask again for a tile nobody wants any more', async () => {
    const controller = new AbortController()
    controller.abort()
    const load = vi.fn().mockRejectedValue(new Error('aborted'))
    await expect(retryOnce(load)(request, controller)).rejects.toThrow('aborted')
    expect(load).toHaveBeenCalledTimes(1)
  })
})
