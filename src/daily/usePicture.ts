import { useEffect, useState } from 'react'

/**
 * The picture, under an address that does not name who is in it.
 *
 * Every depiction is stored as `<figure>.jpg`, and a long press, a drag or
 * "open image in new tab" shows that to a reader who was only trying to look
 * closer. Read into a blob first, the file has no name. The network tab still
 * shows it, which is fine: that is somebody looking for the answer.
 */
export function usePicture(src: string): string | null {
  const [url, setUrl] = useState<string | null>(null)

  useEffect(() => {
    let made: string | null = null
    let gone = false
    void (async () => {
      try {
        const response = await fetch(src)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const blob = await response.blob()
        if (gone) return
        made = URL.createObjectURL(blob)
        setUrl(made)
      } catch {
        // A picture with a name on its file beats no picture.
        if (!gone) setUrl(src)
      }
    })()
    return () => {
      gone = true
      if (made) URL.revokeObjectURL(made)
    }
  }, [src])

  return url
}
