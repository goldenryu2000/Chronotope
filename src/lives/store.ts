import { create } from 'zustand'
import type { Life } from './schema'

/** Whose journey is open, and how far along it the reader is. */
export interface Following {
  pack: string
  entity: string
  /** Counted from 1, as the card and the address both say it. */
  stage: number
  /**
   * The year to stand in on arrival, when an address named one. Absent means
   * the stage's own, which is what every step the reader takes wants.
   */
  year?: number
}

interface LivesState {
  /**
   * Set the moment a journey is asked for, before its document has arrived, so
   * the address and the panel answer to the reader and not to the network.
   *
   * A new object on every step, so choosing the stage already showing travels
   * back to it. That is how a reader who has wandered off comes back.
   */
  following: Following | null
  /** The document, once it is here. Null while it is on its way. */
  life: Life | null
  follow: (following: Following) => void
  arrived: (life: Life) => void
  leave: () => void
}

/**
 * Kept apart from the atlas's own store. The map's year, camera and layers
 * belong to the reader whether or not anyone is being followed, and this moves
 * them only by the same calls everything else uses.
 */
export const useLives = create<LivesState>((set) => ({
  following: null,
  life: null,
  follow: (following) => set((state) => ({
    following,
    life: state.life?.entity === following.entity && state.life.pack === following.pack ? state.life : null,
  })),
  arrived: (life) => set((state) => (
    state.following?.entity === life.entity && state.following.pack === life.pack ? { life } : {}
  )),
  leave: () => set({ following: null, life: null }),
}))
