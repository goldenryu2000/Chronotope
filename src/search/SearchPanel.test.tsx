/** @vitest-environment jsdom */
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Region } from '../data/schemas'
import { useAtlas } from '../state/store'
import SearchButton from './SearchButton'
import SearchPanel from './SearchPanel'
import { testIndex, testLayers } from './testIndex'

let answer: () => Promise<Response>
/** `loadIndex` keeps a region's index for the life of the page, so each test has its own. */
let regionCount = 0

function Harness({ region, onLeave }: { region: Region; onLeave: (href: string) => void }) {
  const [open, setOpen] = useState(false)
  const [button] = useState(() => createRef<HTMLButtonElement>())
  return (
    <>
      <input aria-label="elsewhere" />
      <button type="button">a pin</button>
      <SearchButton open={open} onToggle={() => setOpen(!open)} onOpen={() => setOpen(true)} button={button} />
      {open && (
        <SearchPanel
          region={region} reach={{ start: -3000, end: 2026 }} activePack="gods" layers={testLayers}
          packs={testIndex.packs.map(({ slug, title }) => ({ slug, title, subtitle: '', artifactUrl: '' }))}
          button={button} onClose={() => setOpen(false)} onLeave={onLeave}
        />
      )}
    </>
  )
}

function start() {
  regionCount += 1
  const onLeave = vi.fn()
  const region = {
    id: `plate-${regionCount}`, bbox: [-180, -85, 180, 85], minZoom: 0, maxZoom: 6,
  } as unknown as Region
  render(<Harness region={region} onLeave={onLeave} />)
  return { onLeave, region, user: userEvent.setup() }
}

beforeEach(() => {
  answer = async () => new Response(JSON.stringify(testIndex))
  vi.stubGlobal('fetch', vi.fn(() => answer()))
  useAtlas.setState({ year: -380, pendingView: null, activeLayers: [], selectedId: null })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const field = () => screen.getByRole('combobox')
const chosen = () => document.getElementById(field().getAttribute('aria-activedescendant') ?? '')

describe('opening search', () => {
  it('fetches nothing until it is opened, and then only once', async () => {
    const { user, region } = start()
    expect(fetch).not.toHaveBeenCalled()
    await user.keyboard('/')
    await screen.findByRole('option', { name: /Plato/ })
    await user.keyboard('{Escape}/')
    await screen.findByRole('option', { name: /Plato/ })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(`/${region.id}/search.json`)
  })

  it('answers to / and to Ctrl+K, but not to somebody writing', async () => {
    const { user } = start()
    await user.click(screen.getByLabelText('elsewhere'))
    await user.keyboard('/{Control>}k{/Control}')
    expect(screen.queryByRole('combobox')).toBeNull()
    await user.click(screen.getByText('a pin'))
    await user.keyboard('{Control>}k{/Control}')
    expect(document.activeElement).toBe(field())
    // The key that opened it is not left in it.
    expect(field()).toHaveProperty('value', '')
  })

  it('gives focus back to where it was on Escape, which goes no further', async () => {
    const { user } = start()
    const outer = vi.fn()
    window.addEventListener('keydown', outer)
    await user.click(screen.getByText('a pin'))
    await user.keyboard('/')
    outer.mockClear()
    await user.keyboard('{Escape}')
    expect(outer).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(screen.getByText('a pin'))
    window.removeEventListener('keydown', outer)
  })
})

describe('choosing', () => {
  it('parks a view of a figure in another pack', async () => {
    const { user } = start()
    await user.keyboard('/')
    await screen.findByRole('option', { name: /Plato/ })
    await user.keyboard('hypatia{Enter}')
    expect(useAtlas.getState().pendingView).toMatchObject({ pack: 'thinkers', entityId: 'hypatia', year: 398 })
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('opens a place as a list, and Escape steps back out of it', async () => {
    const { user } = start()
    await user.keyboard('/')
    await screen.findByRole('option', { name: /Plato/ })
    await user.keyboard('alexandria{Enter}')
    expect(screen.getByRole('status').textContent).toBe('Alexandria: 2 figures')
    expect(within(screen.getByRole('listbox')).getAllByRole('option')).toHaveLength(2)
    await user.keyboard('{Escape}')
    expect(field()).toHaveProperty('value', 'alexandria')
    await user.keyboard('{Enter}{ArrowDown}{Enter}')
    expect(useAtlas.getState().pendingView).toMatchObject({ entityId: 'hypatia' })
  })

  it('moves only the timeline for a year', async () => {
    const { user } = start()
    useAtlas.setState({ selectedId: 'athena' })
    await user.keyboard('/350 BCE{Enter}')
    expect(useAtlas.getState()).toMatchObject({ year: -350, selectedId: 'athena', pendingView: null })
  })

  it('lights a layer, and leaves for a tour', async () => {
    const { user, onLeave, region } = start()
    await user.keyboard('/')
    await screen.findByRole('option', { name: /Plato/ })
    await user.keyboard('silk{Enter}')
    expect(useAtlas.getState().pendingView).toMatchObject({ pack: 'gods', layers: ['silk-road'], entityId: null })
    await user.keyboard('/')
    await user.keyboard('grew quiet{Enter}')
    expect(onLeave).toHaveBeenCalledWith(`/${region.id}/tours/quiet`)
  })
})

describe('the list', () => {
  it('starts on the best result, and the arrows go round', async () => {
    const { user } = start()
    await user.keyboard('/')
    await screen.findByRole('option', { name: /Plato/ })
    // Nothing is chosen for a reader who has typed nothing.
    expect(chosen()).toBeNull()
    await user.keyboard('plato')
    expect(chosen()?.textContent).toMatch(/^PlatoFigure/)
    await user.keyboard('{ArrowDown}')
    expect(chosen()?.textContent).toMatch(/^Platonism/)
    await user.keyboard('{ArrowDown}')
    expect(chosen()?.textContent).toMatch(/^PlatoFigure/)
  })

  it('says when nothing matches, and when a year is out of reach', async () => {
    const { user } = start()
    await user.keyboard('/')
    await screen.findByRole('option', { name: /Plato/ })
    await user.keyboard('<b>qqq')
    expect(screen.getByRole('status').textContent).toBe('Nothing on this map is called “<b>qqq”.')
    await user.clear(field())
    await user.keyboard('9000')
    expect(screen.getByRole('status').textContent).toMatch(/runs from 3000 BCE to 2026 CE/)
  })

  it.each([
    ['a failed request', async () => new Response('', { status: 500 })],
    ['a document that is not an index', async () => new Response('{"packs":[{"slug":"../x"}]}')],
    ['something that is not JSON', async () => new Response('<!doctype html>')],
  ])('offers to try again after %s', async (_, broken) => {
    const { user } = start()
    answer = broken
    await user.keyboard('/')
    const again = await screen.findByRole('button', { name: 'Try again' })
    answer = async () => new Response(JSON.stringify(testIndex))
    await user.click(again)
    expect(await screen.findByRole('option', { name: /Plato/ })).toBeTruthy()
  })
})
