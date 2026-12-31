import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { authoredLives, livesOnRegion } from './lives'

describe('the authored lives', () => {
  beforeAll(() => { vi.stubEnv('NEXT_PUBLIC_ARTIFACT_BASE_URL', '/artifacts') })
  afterAll(() => { vi.unstubAllEnvs() })

  // Reading them is the check: shape, order, no year 0, coordinates, https.
  it('all pass the schema', () => {
    expect(authoredLives().length).toBeGreaterThanOrEqual(8)
  })

  it('keep the house style: no em dashes', () => {
    expect(JSON.stringify(authoredLives())).not.toMatch(/\u2014/)
  })

  // Every one, so a file about nobody fails here. Years that disagree with the
  // pack's throw, and fail here too.
  it('are offered on a plate only when they stay on it', async () => {
    expect((await livesOnRegion('world')).map((life) => life.entity).sort())
      .toEqual(authoredLives().map((life) => life.entity).sort())
    expect((await livesOnRegion('india')).map((life) => life.entity)).toEqual(['adi-shankara'])
    expect(await livesOnRegion('nowhere')).toEqual([])
  })
})
