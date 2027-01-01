/** What became of something offered to share. `dismissed` is a change of mind, not a failure. */
export type Shared = 'shared' | 'dismissed' | 'copied' | 'refused'

/**
 * The system's share sheet on a phone, the clipboard elsewhere. `refused` means
 * neither would take it, and the caller should show the text to copy by hand.
 */
export async function shareOrCopy(data: { text: string } | { url: string }): Promise<Shared> {
  // Desktop browsers have a share sheet too, and it is a slower way to the clipboard.
  if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.(data)) {
    try {
      await navigator.share(data)
      return 'shared'
    } catch (cause) {
      if ((cause as Error).name === 'AbortError') return 'dismissed'
    }
  }
  try {
    await navigator.clipboard.writeText('url' in data ? data.url : data.text)
    return 'copied'
  } catch {
    return 'refused'
  }
}
