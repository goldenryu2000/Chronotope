'use client'

import type { GroundPoint } from './point'
import { answersIn, type GroundSource } from './readGround'
import { useHoldings } from './useHoldings'
import { mappedYear } from '../map/borderFilter'
import './Ground.css'

interface Props {
  source: GroundSource
  at: GroundPoint
  year: number
  onAsk: () => void
}

/**
 * The way to a figure's ground from their panel, and the one that needs no map.
 *
 * Offered on the rule a press on the map follows: where that year's map draws
 * land, or a shore close enough to answer. Elsewhere a button would open on
 * nothing.
 */
export default function GroundOffer({ source, at, year, onAsk }: Props) {
  const { ground } = useHoldings(source, at)
  if (!ground || !answersIn(ground, mappedYear(year, source.years))) return null

  return (
    <button type="button" className="ground-offer" onClick={onAsk}>
      Who held this ground
    </button>
  )
}
