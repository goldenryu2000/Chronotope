import { create } from 'zustand'
import type { GroundPoint } from './point'

interface GroundState {
  /** The point whose history is open, or null. */
  at: GroundPoint | null
  stand: (at: GroundPoint) => void
  leave: () => void
}

/** Apart from the atlas's own store, as following a life is: the map draws the mark from it. */
export const useGround = create<GroundState>((set) => ({
  at: null,
  stand: (at) => set({ at }),
  leave: () => set({ at: null }),
}))
