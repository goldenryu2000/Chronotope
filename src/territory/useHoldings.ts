import { useCallback, useEffect, useState } from 'react'
import type { BorderYears } from '../map/borderFilter'
import { samePoint, type GroundPoint } from './point'
import { readGround } from './readGround'
import type { Holding } from './sequence'

/** The archive to read, how close it goes, and the maps it was cut from. */
export interface GroundSource {
  url: string
  zoom: number
  years: BorderYears | undefined
  maps: readonly number[]
}

interface Answer {
  at: GroundPoint
  /** Null when it could not be read. */
  holdings: Holding[] | null
}

export function useHoldings(source: GroundSource, at: GroundPoint) {
  const { url, zoom } = source
  const { lat, lng } = at
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    const point = { lat, lng }
    readGround(url, zoom, point).then(
      (holdings) => { if (!cancelled) setAnswer({ at: point, holdings }) },
      () => { if (!cancelled) setAnswer({ at: point, holdings: null }) },
    )
    return () => { cancelled = true }
  }, [url, zoom, lat, lng, attempt])

  const retry = useCallback(() => {
    setAnswer(null)
    setAttempt((value) => value + 1)
  }, [])

  // Checked where it is read, so one point's answer is never shown under another.
  const mine = answer && samePoint(answer.at, at) ? answer : null
  return { holdings: mine?.holdings ?? null, failed: mine !== null && mine.holdings === null, retry }
}
