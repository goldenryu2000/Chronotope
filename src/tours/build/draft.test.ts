// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { draftKey, EMPTY, readDraft, saveDraft } from './draftStorage'
import { MAX_STOPS, type ReaderStop } from './readerTour'
import { followOtherTabs, useDraft, withoutKeys } from './useDraft'

const stop = (title: string): ReaderStop => ({
  pack: 'one', year: -380, entityId: 'ada', layers: [], title, text: '',
  camera: { center: [20, 40], zoom: 4 },
})
const titles = () => useDraft.getState().stops.map((entry) => entry.title)
const store = () => useDraft.getState()

beforeEach(() => {
  localStorage.clear()
  store().load('plate', false)
})
afterEach(() => vi.restoreAllMocks())

describe('the stored draft', () => {
  it('comes back as it was left, one for each atlas', () => {
    const tour = { title: 'Mine', stops: [stop('a'), stop('b')] }
    expect(saveDraft('plate', tour)).toBe(true)
    expect(readDraft('plate')).toEqual(tour)
    expect(readDraft('other')).toEqual(EMPTY)
  })

  it('survives anything at all being in storage', () => {
    for (const text of ['', '{', 'null', '[]', '7', '{"title":1}', '{"title":"x","stops":{}}', `"${'x'.repeat(300_000)}"`]) {
      localStorage.setItem(draftKey('plate'), text)
      expect(readDraft('plate'), text.slice(0, 20)).toEqual(EMPTY)
    }
  })

  it('drops a bad stop and a bad title, and keeps the rest', () => {
    localStorage.setItem(draftKey('plate'), JSON.stringify({
      title: 'x'.repeat(500),
      stops: [stop('a'), null, { ...stop('b'), year: 0 }, { ...stop('c'), pack: '../x' }, stop('d\u202e')],
    }))
    expect(readDraft('plate')).toEqual({ title: '', stops: [stop('a'), stop('d')] })
  })

  it('is not kept where storage is blocked, and says so', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    store().add(stop('a'))
    expect(store()).toMatchObject({ kept: false })
    expect(titles()).toEqual(['a'])
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    expect(readDraft('plate')).toEqual(EMPTY)
  })
})

describe('the draft', () => {
  it('is saved at every change', () => {
    store().add(stop('a'))
    store().rename('Mine')
    store().edit(store().stops[0].key, { text: 'Words' })
    expect(readDraft('plate')).toEqual({ title: 'Mine', stops: [{ ...stop('a'), text: 'Words' }] })
    expect(readDraft('plate')).toEqual(withoutKeys(store()))
  })

  it('is reordered one place at a time, and not past either end', () => {
    for (const title of ['a', 'b', 'c']) store().add(stop(title))
    const [a, , c] = store().stops.map((entry) => entry.key)
    store().move(c, -1)
    expect(titles()).toEqual(['a', 'c', 'b'])
    store().move(a, -1)
    store().move(a, 1)
    expect(titles()).toEqual(['c', 'a', 'b'])
  })

  it('takes back a removal, until something else is done', () => {
    store().add(stop('a'))
    store().add(stop('b'))
    store().remove(store().stops[0].key)
    expect(titles()).toEqual(['b'])
    store().undo()
    expect(titles()).toEqual(['a', 'b'])
    store().clear()
    expect(localStorage.getItem(draftKey('plate'))).toBeNull()
    store().undo()
    expect(titles()).toEqual(['a', 'b'])
    store().remove(store().stops[0].key)
    store().rename('Later')
    store().undo()
    expect(titles()).toEqual(['b'])
  })

  it('holds no more than a tour can', () => {
    for (let i = 0; i < MAX_STOPS + 3; i += 1) store().add(stop(String(i)))
    expect(store().stops).toHaveLength(MAX_STOPS)
  })

  it('follows the same draft in another tab, and no other', () => {
    const stopFollowing = followOtherTabs()
    saveDraft('plate', { title: 'There', stops: [] })
    window.dispatchEvent(new StorageEvent('storage', { key: draftKey('other') }))
    expect(store().title).toBe('')
    window.dispatchEvent(new StorageEvent('storage', { key: draftKey('plate') }))
    expect(store().title).toBe('There')
    stopFollowing()
  })
})
