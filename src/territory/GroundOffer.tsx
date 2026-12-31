'use client'

import type { GroundPoint } from './point'
import type { GroundSource } from './useHoldings'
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
 * Offered on the rule a press on the map follows: where land is drawn that
 * year. The source's coasts are rough enough to leave Athens in the sea, and a
 * button there would open on nothing.
 */
export default function GroundOffer({ source, at, year, onAsk }: Props) {
  const { holdings } = useHoldings(source, at)
  const drawn = mappedYear(year, source.years)
  if (!holdings?.some((item) => item.from <= drawn && item.to > drawn)) return null

  return (
    <button type="button" className="ground-offer" onClick={onAsk}>
      Who held this ground
    </button>
  )
}
