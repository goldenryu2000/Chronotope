'use client'

import { useState } from 'react'

/**
 * The result as plain text: the system's share sheet on a phone, the
 * clipboard elsewhere, and the text itself to copy by hand if both refuse.
 */
export default function ShareResult({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'manual'>('idle')

  const share = async () => {
    // Desktop browsers have a share sheet too, and it is a slower way to the clipboard.
    if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ text })) {
      try {
        await navigator.share({ text })
        return
      } catch (cause) {
        // Closing the sheet is a change of mind, not a failure.
        if ((cause as Error).name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('manual')
    }
  }

  return (
    <div className="daily__share">
      <button type="button" className="button button--secondary" onClick={() => void share()}>
        Share result
      </button>
      <span role="status">{state === 'copied' && 'Copied, with nothing given away.'}</span>
      {state === 'manual' && (
        <textarea
          className="daily__share-text"
          aria-label="Your result, to copy"
          readOnly
          rows={5}
          value={text}
          onFocus={(event) => event.target.select()}
        />
      )}
    </div>
  )
}
