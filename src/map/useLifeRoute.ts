import type { Map as MapLibreMap } from 'maplibre-gl'
import { useEffect, useRef, type RefObject } from 'react'
import { useLives } from '../lives/store'
import type { ThemeId } from '../theme/themes'
import { LifeRoute } from './lifeRoute'
import './LifeRoute.css'

/** Draws whichever journey is being followed. Nothing at all when none is. */
export function useLifeRoute(map: RefObject<MapLibreMap | null>, ready: boolean, theme: ThemeId): void {
  const life = useLives((state) => state.life)
  const stage = useLives((state) => state.following?.stage)
  const route = useRef<LifeRoute | null>(null)

  useEffect(() => {
    const instance = map.current
    if (!instance || !ready) return
    const drawn = new LifeRoute(instance, (index) => {
      const { following, follow } = useLives.getState()
      if (following) follow({ pack: following.pack, entity: following.entity, stage: index + 1 })
    })
    route.current = drawn
    return () => {
      drawn.clear()
      route.current = null
    }
  }, [map, ready])

  useEffect(() => {
    if (life && stage !== undefined && life.stages[stage - 1]) route.current?.show(life, stage - 1)
    else route.current?.clear()
  }, [life, stage, ready])

  useEffect(() => {
    route.current?.repaint()
  }, [theme])
}
