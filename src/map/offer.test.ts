import { describe, expect, it } from 'vitest'
import { offered, placeCaption } from './offer'

describe('offered', () => {
  const shares = (a: number, b: number) => [{ id: 'a', share: a }, { id: 'b', share: b }]

  it('says nothing before the reader has gone closer, whatever is on screen', () => {
    expect(offered(shares(0.9, 0), null, false)).toBeNull()
    expect(offered(shares(0.9, 0), 'a', false)).toBeNull()
  })

  it('waits for a plate to fill enough of the view, and lets go later than it took hold', () => {
    expect(offered(shares(0.23, 0), null, true)).toBeNull()
    expect(offered(shares(0.27, 0), null, true)).toBe('a')
    expect(offered(shares(0.23, 0), 'a', true)).toBe('a')
    expect(offered(shares(0.19, 0), 'a', true)).toBeNull()
  })

  it('offers one plate at a time, the one filling more of the view', () => {
    expect(offered(shares(0.3, 0.5), null, true)).toBe('b')
    expect(offered(shares(0.3, 0.5), 'a', true)).toBe('b')
    // Held, but the other is not yet worth offering.
    expect(offered(shares(0.21, 0.25), 'a', true)).toBe('a')
  })

  it('does not take turns between two that both cover the screen', () => {
    expect(offered(shares(1, 1), 'a', true)).toBe('a')
    expect(offered(shares(1, 1), 'b', true)).toBe('b')
  })
})

describe('placeCaption', () => {
  const area = { left: 0, top: 0, right: 1000, bottom: 600 }
  const size = { width: 300, height: 80 }
  const mark = (x: number, y: number, half = 12) => ({ left: x - half, right: x + half, top: y - half, bottom: y + half })

  it('takes the middle when nothing stands there', () => {
    expect(placeCaption(area, size, [mark(100, 100)])).toEqual({ x: 500, y: 300 })
  })

  it('moves off a mark by no more than it has to', () => {
    const at = placeCaption(area, size, [mark(500, 300)])
    expect(at.x).toBe(500)
    expect(Math.abs(at.y - 300)).toBeGreaterThanOrEqual(52)
    expect(Math.abs(at.y - 300)).toBeLessThan(80)
  })

  it('stays where it is while that is clear, and leaves when it is not', () => {
    const here = { x: 320, y: 200 }
    expect(placeCaption(area, size, [mark(500, 300)], here)).toEqual(here)
    expect(placeCaption(area, size, [mark(320, 200)], here)).toEqual({ x: 500, y: 300 })
    expect(placeCaption(area, size, [], { x: 20, y: 200 })).toEqual({ x: 500, y: 300 })
  })

  it('never leaves the area, and sits in the middle of one too small for it', () => {
    const everywhere = Array.from({ length: 40 }, (_, i) => mark((i % 8) * 140, Math.floor(i / 8) * 150, 60))
    const at = placeCaption(area, size, everywhere)
    expect(at.x).toBeGreaterThanOrEqual(150)
    expect(at.x).toBeLessThanOrEqual(850)
    expect(placeCaption({ left: 0, top: 0, right: 200, bottom: 50 }, size, [mark(100, 25)])).toEqual({ x: 100, y: 25 })
  })
})
