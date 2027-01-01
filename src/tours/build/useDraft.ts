import { create } from 'zustand'
import { draftKey, EMPTY, readDraft, saveDraft } from './draftStorage'
import { MAX_STOPS, type ReaderStop, type ReaderTour } from './readerTour'

/** A stop with a name of its own, so a list can be reordered under a reader's hands. */
export interface DraftStop extends ReaderStop {
  key: number
}

interface Draft {
  title: string
  stops: readonly DraftStop[]
}

interface DraftState extends Draft {
  region: string | null
  /** Whether the builder is on screen. */
  open: boolean
  /** Whether the browser is keeping the draft. */
  kept: boolean
  /** The draft as it was before something was taken out of it. */
  before: Draft | null

  load: (region: string, open: boolean) => void
  setOpen: (open: boolean) => void
  rename: (title: string) => void
  add: (stop: ReaderStop) => void
  edit: (key: number, change: Partial<ReaderStop>) => void
  /** One place earlier or later. */
  move: (key: number, by: 1 | -1) => void
  remove: (key: number) => void
  clear: () => void
  undo: () => void
}

let keys = 0
const keyed = ({ title, stops }: ReaderTour): Draft => ({
  title, stops: stops.map((stop) => ({ ...stop, key: (keys += 1) })),
})

/** The draft as it is stored and sent, without the list's own names for things. */
export const withoutKeys = ({ title, stops }: Draft): ReaderTour => ({
  title,
  stops: stops.map(({ pack, year, entityId, camera, layers, title: name, text }) =>
    ({ pack, year, entityId, camera, layers, title: name, text })),
})

/**
 * The draft for the atlas on screen. Every change is saved as it is made, so
 * there is no button for it and nothing to lose by closing the page.
 */
export const useDraft = create<DraftState>((set, get) => {
  const commit = (change: Partial<Draft>, before: Draft | null = null) => {
    const { region, title, stops } = get()
    const next = { title, stops, ...change }
    set({ ...next, before, kept: region !== null && saveDraft(region, withoutKeys(next)) })
  }
  const now = (): Draft => ({ title: get().title, stops: get().stops })

  return {
    region: null,
    open: false,
    kept: true,
    before: null,
    ...keyed(EMPTY),

    load: (region, open) => set({ region, open, kept: true, before: null, ...keyed(readDraft(region)) }),
    setOpen: (open) => set({ open }),
    rename: (title) => commit({ title }),
    add: (stop) => {
      const { stops } = get()
      if (stops.length < MAX_STOPS) commit({ stops: [...stops, { ...stop, key: (keys += 1) }] })
    },
    edit: (key, change) => commit({
      stops: get().stops.map((stop) => (stop.key === key ? { ...stop, ...change } : stop)),
    }),
    move: (key, by) => {
      const stops = [...get().stops]
      const from = stops.findIndex((stop) => stop.key === key)
      const to = from + by
      if (from < 0 || to < 0 || to >= stops.length) return
      stops.splice(to, 0, ...stops.splice(from, 1))
      commit({ stops })
    },
    remove: (key) => commit({ stops: get().stops.filter((stop) => stop.key !== key) }, now()),
    clear: () => commit(keyed(EMPTY), now()),
    undo: () => {
      const { before } = get()
      if (before) commit(before)
    },
  }
})

/** Follows the same draft being written in another tab. */
export function followOtherTabs(): () => void {
  const onStorage = (event: StorageEvent) => {
    const { region, open, load } = useDraft.getState()
    if (region && (event.key === draftKey(region) || event.key === null)) load(region, open)
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}
