import { useCallback, useEffect, useState } from 'react'
import { samePoint, type GroundPoint } from './point'
import { readGround, type Ground, type GroundSource } from './readGround'

interface Answer {
  at: GroundPoint
  /** Null when it could not be read. */
  ground: Ground | null
}

export function useHoldings(source: GroundSource, at: GroundPoint) {
  const { lat, lng } = at
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    const point = { lat, lng }
    readGround(source, point).then(
      (ground) => { if (!cancelled) setAnswer({ at: point, ground }) },
      () => { if (!cancelled) setAnswer({ at: point, ground: null }) },
    )
    return () => { cancelled = true }
  }, [source, lat, lng, attempt])

  const retry = useCallback(() => {
    setAnswer(null)
    setAttempt((value) => value + 1)
  }, [])

  // Checked where it is read, so one point's answer is never shown under another.
  const mine = answer && samePoint(answer.at, at) ? answer : null
  return { ground: mine?.ground ?? null, failed: mine !== null && mine.ground === null, retry }
}
