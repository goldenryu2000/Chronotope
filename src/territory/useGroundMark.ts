import { Marker, type Map as MapLibreMap } from 'maplibre-gl'
import { useEffect, type RefObject } from 'react'
import { useGround } from './store'
import './Ground.css'

/**
 * Marks the point whose history is open.
 *
 * Called for each map of a split, so the same ground is marked in both years.
 * It takes no presses: what is under it is still the map.
 */
export function useGroundMark(map: RefObject<MapLibreMap | null>, ready: boolean): void {
  const at = useGround((state) => state.at)

  useEffect(() => {
    const instance = map.current
    if (!instance || !ready || !at) return
    const element = document.createElement('div')
    element.className = 'ground-mark'
    // The panel says where this is in words.
    element.setAttribute('aria-hidden', 'true')
    const marker = new Marker({ element, anchor: 'center' }).setLngLat([at.lng, at.lat]).addTo(instance)
    return () => { marker.remove() }
  }, [map, ready, at])
}
