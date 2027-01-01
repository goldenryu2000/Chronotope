'use client'

import type { MapLibreMap } from 'maplibre-gl'
import { useEffect, useRef, useState } from 'react'
import { measureInsets } from '../layout/measure'
import './Ground.css'

/** Said of the map itself, for a reader who cannot see the cross. */
const HOW = 'Arrow keys move the map. Enter tells who held the ground in the middle of it.'

/**
 * The middle of the map nothing is drawn over.
 *
 * Not the middle of the screen, which on a phone can be under a sheet and on a
 * split map is the line between the two years.
 */
function middle(): { x: number; y: number } {
  const { viewport, insets } = measureInsets()
  return {
    x: Math.round((insets.left + viewport.width - insets.right) / 2),
    y: Math.round((insets.top + viewport.height - insets.bottom) / 2),
  }
}

interface Props {
  map: MapLibreMap
  /** Whether there was ground there to ask about. */
  onAsk: (x: number, y: number) => Promise<boolean>
}

/**
 * Pointing at the map without a pointer.
 *
 * The map already takes the keyboard: Tab reaches it, the arrows pan it and
 * plus and minus zoom it. What was missing was a way to say "here", so while it
 * has the focus a cross marks the middle, and Enter asks about that.
 */
export default function GroundAim({ map, onAsk }: Props) {
  const [aim, setAim] = useState<{ x: number; y: number } | null>(null)
  const [answer, setAnswer] = useState('')
  const ask = useRef(onAsk)
  useEffect(() => {
    ask.current = onAsk
  })

  useEffect(() => {
    const canvas = map.getCanvas()
    let shown = false
    // An answer can take a moment, and is not said once the reader has moved on.
    let asked = 0
    const say = (words: string) => {
      asked += 1
      setAnswer(words)
    }
    const show = () => {
      shown = true
      setAim(middle())
    }
    const onFocus = () => {
      // Only for someone at a keyboard. A press focuses the map too.
      if (canvas.matches(':focus-visible')) show()
    }
    const hide = () => {
      shown = false
      setAim(null)
      say('')
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      if (event.key !== 'Enter') {
        if (event.key.startsWith('Arrow')) show()
        say('')
        return
      }
      event.preventDefault()
      show()
      const { x, y } = middle()
      say('')
      const mine = asked
      const reply = (words: string) => { if (asked === mine) setAnswer(words) }
      ask.current(x, y).then(
        (found) => reply(found ? '' : 'No land is drawn in the middle of the map.'),
        () => reply('The maps of this place did not load.'),
      )
    }
    // The clear area changes shape as panels come and go and the window turns.
    const again = () => { if (shown) setAim(middle()) }

    const described = canvas.getAttribute('aria-description')
    canvas.setAttribute('aria-description', HOW)
    canvas.addEventListener('focus', onFocus)
    canvas.addEventListener('blur', hide)
    canvas.addEventListener('pointerdown', hide)
    canvas.addEventListener('keydown', onKeyDown)
    map.on('resize', again)
    map.on('moveend', again)
    return () => {
      asked += 1
      if (described === null) canvas.removeAttribute('aria-description')
      else canvas.setAttribute('aria-description', described)
      canvas.removeEventListener('focus', onFocus)
      canvas.removeEventListener('blur', hide)
      canvas.removeEventListener('pointerdown', hide)
      canvas.removeEventListener('keydown', onKeyDown)
      map.off('resize', again)
      map.off('moveend', again)
    }
  }, [map])

  return (
    <>
      <p className="ground-answer" role="status">{answer}</p>
      {aim && (
        <div className="ground-aim" aria-hidden="true" style={{ left: aim.x, top: aim.y }}>
          <span className="ground-aim__hint">{answer || 'Enter: who held this ground'}</span>
        </div>
      )}
    </>
  )
}
