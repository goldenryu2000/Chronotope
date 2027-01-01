import { expect, test, type Page } from '@playwright/test'

/**
 * Two years on one map, driven the way a reader would drive it.
 *
 * What matters here cannot be seen from a unit test: that the two maps really
 * draw different centuries, stay under one camera, and answer for the half the
 * pointer is on.
 */

// One at a time. Without a GPU every map here is drawn in software, and each of
// these pages holds two: side by side they starve the timing of other files.
test.describe.configure({ mode: 'default' })

interface MapHandle {
  getCenter(): { lng: number; lat: number }
  getZoom(): number
  getFilter(layer: string): unknown[]
  jumpTo(options: { center: [number, number]; zoom: number }): void
  project(at: [number, number]): { x: number; y: number }
  queryRenderedFeatures(options: { layers: string[] }): { properties: { name?: string } }[]
  getLayer(id: string): unknown
  getLayoutProperty(layer: string, name: string): unknown
  getPaintProperty(layer: string, name: string): unknown
  isMoving(): boolean
  areTilesLoaded(): boolean
}
type Handles = { __map: MapHandle; __beside?: MapHandle }

const EUROPE = { center: [20, 46] as [number, number], zoom: 3.4 }

async function opened(page: Page, url: string) {
  await page.goto(url)
  await expect(page.locator('.curtain')).toHaveAttribute('data-done', 'true', { timeout: 30_000 })
}

async function split(page: Page, url = '/world/philosophy?year=1914&beside=1920') {
  await opened(page, url)
  await expect(page.locator('.compare__line')).toBeVisible({ timeout: 15_000 })
}

async function look(page: Page, { center, zoom } = EUROPE) {
  await page.evaluate(
    ([c, z]) => (window as unknown as Handles).__map.jumpTo({ center: c, zoom: z }),
    [center, zoom] as const,
  )
  await settled(page)
}

const settled = (page: Page) => page.waitForFunction(() => {
  const { __map, __beside } = window as unknown as Handles
  return [__map, __beside].every((map) => !map || (!map.isMoving() && map.areTilesLoaded()))
})

/** The names drawn on each map, whatever half of it is showing. */
const names = (page: Page) => page.evaluate(() => {
  const { __map, __beside } = window as unknown as Handles
  const on = (map?: MapHandle) =>
    map ? map.queryRenderedFeatures({ layers: ['borders-fill'] }).map((f) => f.properties.name ?? '') : []
  return { first: on(__map), second: on(__beside) }
})

const cameras = (page: Page) => page.evaluate(() => {
  const { __map, __beside } = window as unknown as Handles
  const of = (map: MapHandle) => {
    const { lng, lat } = map.getCenter()
    return [lng, lat, map.getZoom()].map((n) => n.toFixed(6)).join()
  }
  return [of(__map), of(__beside!)]
})

const lineAt = async (page: Page) => {
  const box = (await page.locator('.compare__line').boundingBox())!
  return box.x + box.width / 2
}

const yearOf = (page: Page, side: 'left' | 'right') => page.locator(`.compare__year[data-side="${side}"]`)

test('1914 beside 1920: two centuries of borders under one camera', async ({ page }) => {
  await split(page)
  await look(page)

  await expect(yearOf(page, 'left')).toHaveText('1914 CE')
  await expect(yearOf(page, 'right')).toHaveText('1920 CE')
  await expect.poll(async () => (await names(page)).second.some((n) => /Poland/.test(n))).toBe(true)
  const drawn = await names(page)
  expect(drawn.first.some((n) => /Austro-Hungarian/.test(n))).toBe(true)
  expect(drawn.second.some((n) => /Austro-Hungarian/.test(n))).toBe(false)

  // Dragged from the right half, which is the map that owns no gestures.
  await page.mouse.move(1000, 250)
  await page.mouse.down()
  await page.mouse.move(900, 300, { steps: 6 })
  const [during, copy] = await cameras(page)
  expect(copy).toBe(during)
  await page.mouse.up()
  await settled(page)
  const [first, second] = await cameras(page)
  expect(second).toBe(first)
})

test('entering offers a year that differs, and leaving puts the reader back', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1916')
  await look(page)
  const before = await page.evaluate(() => (window as unknown as Handles).__map.getCenter())

  await page.getByRole('button', { name: 'Compare two years' }).click()
  await expect(yearOf(page, 'left')).toHaveText('1916 CE')
  await expect(yearOf(page, 'right')).toHaveText('1920 CE')
  await expect(yearOf(page, 'right')).toHaveAttribute('aria-pressed', 'true')
  await expect(page).toHaveURL(/year=1916&beside=1920/)

  await page.keyboard.press('Escape')
  await expect(page.locator('.compare__line')).toHaveCount(0)
  await expect(page.locator('.compare-plate')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as Handles).__beside)).toBeUndefined()
  await expect(page.getByTestId('year-readout')).toHaveText('1916 CE')
  await expect(page).toHaveURL(/\?year=1916$/)
  expect(await page.evaluate(() => (window as unknown as Handles).__map.getCenter())).toEqual(before)
})

test('Back leaves the split, Forward and a reload return to it', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1916')
  await page.getByRole('button', { name: 'Compare two years' }).click()
  await expect(page.locator('.compare__line')).toBeVisible()
  const right = await yearOf(page, 'right').innerText()

  await page.goBack()
  await expect(page.locator('.compare__line')).toHaveCount(0)
  await expect(page.getByTestId('year-readout')).toHaveText('1916 CE')

  await page.goForward()
  await expect(yearOf(page, 'right')).toHaveText(right)

  await page.reload()
  await expect(yearOf(page, 'left')).toHaveText('1916 CE', { timeout: 30_000 })
  await expect(yearOf(page, 'right')).toHaveText(right)
})

test('the timeline moves one half, and turning to the other swaps which', async ({ page }) => {
  await split(page)
  const forward = page.getByRole('button', { name: 'Forward one year' })

  await forward.click()
  await expect(yearOf(page, 'left')).toHaveText('1915 CE')
  await expect(yearOf(page, 'right')).toHaveText('1920 CE')

  await yearOf(page, 'right').click()
  await expect(page.getByTestId('year-readout')).toHaveText('1920 CE')
  await forward.click()
  await expect(yearOf(page, 'left')).toHaveText('1915 CE')
  await expect(yearOf(page, 'right')).toHaveText('1921 CE')
  await expect(page).toHaveURL(/year=1915&beside=1921/)

  // Pressing the map does the same as pressing its year.
  await page.mouse.click(200, 300)
  await expect(yearOf(page, 'left')).toHaveAttribute('aria-pressed', 'true')
})

test('the chip names the territory of the half under the pointer', async ({ page }) => {
  await split(page)
  await look(page)
  const vienna = await page.evaluate(() => {
    const at = (window as unknown as Handles).__map.project([15.2, 47.4])
    return { x: at.x, y: at.y }
  })
  const chip = page.locator('.map__polity')

  await page.mouse.move(vienna.x, vienna.y + 2)
  await expect(chip).toHaveCount(1)
  await expect(chip.locator('.map__polity-year')).toHaveText('1914 CE')
  await expect(chip.locator('.map__polity-name')).toHaveText(/Austro-Hungarian/)

  // The same spot, once the divider has crossed it.
  await page.locator('.compare__line').focus()
  await page.keyboard.press('Home')
  await expect.poll(() => lineAt(page)).toBeLessThan(vienna.x)
  await page.mouse.move(vienna.x, vienna.y)
  await expect(chip.locator('.map__polity-year')).toHaveText('1920 CE')
  await expect(chip.locator('.map__polity-name')).toHaveText('Austria')
  await expect(chip).toContainText(/Austro-Hungarian.* in 1914 CE/)
})

test('a pin on either half opens its figure', async ({ page }) => {
  await split(page)
  await look(page, { center: [5, 46], zoom: 3.4 })
  await page.locator('.compare__line').focus()
  await page.keyboard.press('Home')

  await page.locator('.compare-plate .pin', { hasText: 'Wittgenstein' }).click()
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', /Wittgenstein/)
  await expect(yearOf(page, 'right')).toHaveAttribute('aria-pressed', 'true')

  // Escape closes the figure first, and only then the split.
  await page.keyboard.press('Escape')
  await expect(page.locator('.panel')).toHaveCount(0)
  await expect(page.locator('.compare__line')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.compare__line')).toHaveCount(0)
})

test('the divider answers to the pointer and the keyboard, within bounds', async ({ page }) => {
  await split(page)
  const line = page.locator('.compare__line')
  const width = page.viewportSize()!.width
  expect(await lineAt(page)).toBeCloseTo(width / 2, 0)

  const grip = (await page.locator('.compare__grip').boundingBox())!
  await page.mouse.move(grip.x + 22, grip.y + 22)
  await page.mouse.down()
  await page.mouse.move(grip.x - 178, grip.y + 22, { steps: 4 })
  await page.mouse.up()
  expect(await lineAt(page)).toBeCloseTo(width / 2 - 200, 0)

  await line.focus()
  const from = await lineAt(page)
  await page.keyboard.press('ArrowRight')
  expect(await lineAt(page)).toBeGreaterThan(from)

  for (const [key, side] of [['Home', 'left'], ['End', 'right']] as const) {
    await page.keyboard.press(key)
    const year = (await yearOf(page, side).boundingBox())!
    expect(year.x).toBeGreaterThanOrEqual(0)
    expect(year.x + year.width).toBeLessThanOrEqual(width)
  }
})

test('each half draws its own lit layers, and both follow the theme', async ({ page }) => {
  await split(page, '/world/philosophy?year=1400&beside=1500')
  await page.getByRole('button', { name: /^Layers/ }).click()
  await page.getByRole('checkbox', { name: /Silk Road/ }).check()

  // In use until 1450: there on the left, and long gone on the right.
  const drawn = () => page.evaluate(() => {
    const { __map, __beside } = window as unknown as Handles
    const line = 'layer-line-silk-road'
    // Asked for first: MapLibre reports a question about a missing layer as an error.
    const on = (map: MapHandle) =>
      Boolean(map.getLayer(line)) && map.getLayoutProperty(line, 'visibility') === 'visible'
    return [on(__map), on(__beside!)]
  })
  await expect.poll(drawn).toEqual([true, false])
  await page.keyboard.press('Escape')
  await page.locator('.compare__year[data-side="right"]').click()
  await expect.poll(drawn).toEqual([true, false])

  const seas = () => page.evaluate(() => {
    const { __map, __beside } = window as unknown as Handles
    return [__map, __beside!].map((map) => map.getPaintProperty('sea', 'background-color'))
  })
  const [before] = await seas()
  await page.locator('.theme-toggle').click()
  await expect.poll(async () => (await seas())[0]).not.toBe(before)
  const [first, second] = await seas()
  expect(second).toBe(first)
})

test('two years of one snapshot are said to be one', async ({ page }) => {
  await split(page, '/world/philosophy?year=1915&beside=1918')
  const note = page.locator('.empty')
  await expect(note).toContainText('one set of borders')
  await note.getByRole('button').click()
  await expect(note).toHaveCount(0)
})

test('a bad second year is ignored and a distant one is clamped', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1914&beside=<script>')
  await expect(page.locator('.compare-plate')).toHaveCount(0)
  await split(page, '/world/philosophy?year=1914&beside=99999')
  await expect(yearOf(page, 'right')).toHaveText('2026 CE')
})

// East Asia lies near the end of the world, where MapLibre has views of its own.
for (const [plate, at] of [['east-asia', [120, 30]], ['cordoba-to-samarkand', [44, 33]]] as const) {
  test(`the halves of ${plate} stay in register on a wide, short screen`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 620 })
    await split(page, `/${plate}/philosophy?year=1760&beside=1850`)
    const apart = () => page.evaluate(([lng, lat]) => {
      const { __map, __beside } = window as unknown as Handles
      const [a, b] = [__map.project([lng, lat]), __beside!.project([lng, lat])]
      return Math.hypot(a.x - b.x, a.y - b.y)
    }, at)
    await expect.poll(apart).toBeLessThan(1)
  })
}

test('a tour offers no split', async ({ page }) => {
  await opened(page, '/world/tours/gods-grew-quiet/1?beside=1920')
  await expect(page.locator('.compare-toggle, .compare-plate')).toHaveCount(0)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true })

  test('a pinch with a finger on each half moves one camera', async ({ page }) => {
    await split(page)
    await look(page, { center: [20, 46], zoom: 2.8 })
    const zoom = () => page.evaluate(() => (window as unknown as Handles).__map.getZoom())
    const before = await zoom()

    const session = await page.context().newCDPSession(page)
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', spread: number) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [
          { x: 195 - spread, y: 350, id: 1 }, { x: 195 + spread, y: 350, id: 2 },
        ],
      })
    await touch('touchStart', 40)
    for (let spread = 50; spread <= 120; spread += 10) await touch('touchMove', spread)
    await touch('touchEnd', 0)
    await settled(page)

    expect(await zoom()).toBeGreaterThan(before + 0.5)
    const [first, second] = await cameras(page)
    expect(second).toBe(first)
  })
})
