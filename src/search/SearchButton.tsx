'use client'

import { useEffect, type RefObject } from 'react'
import './Search.css'

interface Props {
  open: boolean
  onToggle: () => void
  onOpen: () => void
  button: RefObject<HTMLButtonElement | null>
}

/** Whether a key pressed here is somebody writing. */
function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement &&
    (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
}

/**
 * The way into search, and the keys that open it.
 *
 * Both live here so they come and go together: where there is no button there
 * is no shortcut either, and a key that silently did something unlabelled
 * would be the worse half of the feature.
 */
export default function SearchButton({ open, onToggle, onOpen, button }: Props) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || isTyping(event.target)) return
      const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey
      const palette = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) &&
        !event.altKey && !event.shiftKey
      if (!slash && !palette) return
      // Both belong to some browsers' own find or address bar.
      event.preventDefault()
      onOpen()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onOpen])

  return (
    <button
      ref={button}
      type="button"
      className="search-button"
      onClick={onToggle}
      aria-expanded={open}
      aria-keyshortcuts="/ Control+K Meta+K"
      aria-label="Search this atlas"
      title="Search this atlas ( / )"
      data-search=""
    >
      <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <circle cx="6.8" cy="6.8" r="4.3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10.1 10.1l3.7 3.7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    </button>
  )
}
