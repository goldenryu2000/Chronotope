/**
 * How wide a name is drawn on the map.
 *
 * `layoutPins` guessed it from the number of letters, which was right for one
 * face at one size. The two themes are set in different faces, and a guess wide
 * enough for both hid names there was room for.
 *
 * Asked for every name on every frame of a pan, so each answer is kept until
 * the theme changes or the faces finish loading.
 */
export class NameWidths {
  private readonly kept = new Map<string, number>()
  private readonly pen = document.createElement('canvas').getContext?.('2d') ?? null
  private theme: string | undefined
  private alive = true

  constructor(private readonly container: HTMLElement, onChange: () => void) {
    // Until the face arrives the browser measures its stand-in.
    void document.fonts?.ready.then(() => {
      if (!this.alive) return
      this.theme = undefined
      this.kept.clear()
      onChange()
    })
  }

  width = (text: string): number => {
    const theme = document.documentElement.dataset.theme ?? ''
    if (theme !== this.theme) {
      this.theme = theme
      this.kept.clear()
      if (this.pen) this.pen.font = this.face()
    }
    let width = this.kept.get(text)
    if (width === undefined) {
      width = this.pen?.measureText(text).width ?? text.length * 6.2
      this.kept.set(text, width)
    }
    return width
  }

  destroy(): void {
    this.alive = false
  }

  /** The face as the stylesheet sets it, read off a name nobody sees. */
  private face(): string {
    const name = document.createElement('span')
    name.className = 'pin__label'
    name.style.visibility = 'hidden'
    this.container.append(name)
    const { fontSize, fontFamily } = getComputedStyle(name)
    name.remove()
    return `${fontSize} ${fontFamily}`
  }
}
