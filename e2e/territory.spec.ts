import { expect, test, type Page } from '@playwright/test'

/**
 * Asking who held a place, by every way there is to ask.
 *
 * What the maps say of a point, and in what words, is `src/territory/*.test.ts`'s
 * business. This is about reaching it, sharing the screen, and getting back out.
 */

// One at a time, for the reason compare.spec.ts gives: every map here is drawn
// in software, and some of these pages hold two.
test.describe.configure({ mode: 'default' })

interface MapHandle {
  jumpTo(options: { center: [number, number]; zoom: number }): void
  project(at: [number, number]): { x: number; y: number }
  unproject(at: [number, number]): { lng: number; lat: number }
  getCenter(): { lng: number; lat: number }
  getZoom(): number
  getFilter(layer: string): unknown[]
  isMoving(): boolean
  areTilesLoaded(): boolean
}
type Handles = { __map: MapHandle; __beside?: MapHandle }

const VIENNA: [number, number] = [16.37, 48.21]
/** Bare land in 1450 with nobody standing by. */
const TIMBUKTU: [number, number] = [-3, 16.77]
/** In the sea on 46 of the 48 maps. */
const ATHENS: [number, number] = [23.73, 37.98]
const MID_ATLANTIC: [number, number] = [-35, 30]

async function opened(page: Page, url: string) {
  await page.goto(url)
  await expect(page.locator('.curtain[data-done="true"]')).toHaveCount(1, { timeout: 30_000 })
}

const settled = (page: Page) => page.waitForFunction(() => {
  const { __map, __beside } = window as unknown as Handles
  return [__map, __beside].every((map) => !map || (!map.isMoving() && map.areTilesLoaded()))
})

async function look(page: Page, center: [number, number], zoom = 4) {
  await page.evaluate(
    ([c, z]) => (window as unknown as Handles).__map.jumpTo({ center: c, zoom: z }), [center, zoom] as const,
  )
  await settled(page)
}

const spot = (page: Page, at: [number, number]) =>
  page.evaluate((c) => (window as unknown as Handles).__map.project(c), at)

async function press(page: Page, at: [number, number]) {
  const { x, y } = await spot(page, at)
  await page.mouse.click(x, y)
}

const panel = (page: Page) => page.locator('.ground')
const current = (page: Page) => page.locator('.ground__row[aria-current="true"]')
const mark = (page: Page) => page.locator('.ground-mark')
const year = (page: Page) => page.getByTestId('year-readout')

/** The mark is on the screen with nothing over it. */
async function expectInTheClear(page: Page) {
  await settled(page)
  await expect.poll(() => mark(page).first().evaluate((element) => {
    const r = element.getBoundingClientRect()
    const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2]
    return x > 0 && y > 0 && x < window.innerWidth && y < window.innerHeight
      && !document.elementsFromPoint(x, y).some((hit) => hit.closest('[data-layout]'))
  })).toBe(true)
}

test('a press on land tells who held it, and a period can be gone to', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450')
  await look(page, VIENNA, 5)
  await press(page, VIENNA)

  await expect(panel(page)).toBeFocused()
  await expect(current(page)).toContainText('Holy Roman Empire')
  await expect(current(page)).toContainText('By 1000 CE, and still in 1700 CE')
  await expect(current(page)).toContainText('The map now, 1450 CE')
  await expect(page).toHaveURL(/\?year=1450&at=48\.\d+,16\.\d+$/)
  await expectInTheClear(page)

  const before = await page.evaluate(() => {
    const { lng, lat } = (window as unknown as Handles).__map.getCenter()
    return [lng, lat]
  })
  await panel(page).getByRole('button', { name: /^Austro-Hungarian Empire/ }).click()
  await expect(year(page)).toHaveText('1914 CE')
  await expect(current(page)).toContainText('Austro-Hungarian Empire')
  await expect(mark(page)).toHaveCount(1)
  expect(await page.evaluate(() => JSON.stringify((window as unknown as Handles).__map.getFilter('borders-fill'))))
    .toContain('1914')
  expect(await page.evaluate(() => {
    const { lng, lat } = (window as unknown as Handles).__map.getCenter()
    return [lng, lat]
  })).toEqual(before)
  await expect(page).toHaveURL(/year=1914&at=/)
})

test('the answer does not depend on how close the reader is', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450&at=48.21,16.37')
  await expect(page.locator('.ground__row').first()).toBeVisible()
  const far = await page.locator('.ground__holder').allTextContents()
  await opened(page, '/world/philosophy?year=1450')
  await look(page, VIENNA, 6)
  await page.goto('/world/philosophy?year=1450&at=48.21,16.37')
  await expect(page.locator('.ground__row').first()).toBeVisible()
  expect(await page.locator('.ground__holder').allTextContents()).toEqual(far)
  expect(far.length).toBeGreaterThan(10)
})

test('an address opens on its point, and Back closes what a press opened', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450')
  await look(page, TIMBUKTU)
  await press(page, TIMBUKTU)
  await expect(panel(page)).toBeVisible()
  await page.locator('button.ground__row').last().click()
  await expect(year(page)).not.toHaveText('1450 CE')
  // The address follows a moment behind the year.
  await expect(page).not.toHaveURL(/year=1450/)

  await page.reload()
  await expect(panel(page)).toBeVisible({ timeout: 30_000 })
  await expect(year(page)).not.toHaveText('1450 CE')
  await expectInTheClear(page)

  await page.goBack()
  await expect(panel(page)).toHaveCount(0)
  await expect(mark(page)).toHaveCount(0)
  await expect(year(page)).toHaveText('1450 CE')
  await expect(page).toHaveURL(/\?year=1450$/)
  await page.goForward()
  await expect(panel(page)).toBeVisible()
})

test('one entry however many places are pressed, and closing leaves none behind', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450')
  await look(page, TIMBUKTU)
  const entries = () => page.evaluate(() => window.history.length)
  await press(page, TIMBUKTU)
  await expect(panel(page)).toBeVisible()
  const one = await entries()
  const first = page.url()
  await press(page, [2, 14])
  await expect(page).not.toHaveURL(first)
  expect(await entries()).toBe(one)

  await page.locator('button.ground__row').last().click()
  const moved = await year(page).textContent()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(page).not.toHaveURL(/at=/)
  // Closing keeps the year the reader went to. Only Back undoes that.
  await expect(year(page)).toHaveText(moved!)
  await page.waitForTimeout(600)
  await expect(year(page)).toHaveText(moved!)
})

for (const at of ['91,0', '48.21', '1e1,2', '<b>,1', '48.21,16.37,1', 'NaN,NaN']) {
  test(`a point of ${at} is ignored`, async ({ page }) => {
    await opened(page, `/world/philosophy?year=1450&at=${encodeURIComponent(at)}`)
    await expect(year(page)).toHaveText('1450 CE')
    await expect(panel(page)).toHaveCount(0)
    await expect(page).toHaveURL(/\?year=1450$/)
  })
}

test('a point off the plate is ignored', async ({ page }) => {
  await opened(page, '/india/philosophy?year=1450&at=48.21,16.37')
  await expect(year(page)).toHaveText('1450 CE')
  await expect(panel(page)).toHaveCount(0)
})

test('a point nothing was ever drawn over says so', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450&at=30,-35')
  await expect(panel(page)).toContainText('None of the 48 maps draws any land here')
  await expect(page.locator('.ground__row')).toHaveCount(0)
})

test('the sea is not land, and closes what is open', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450')
  await look(page, MID_ATLANTIC, 3)
  await press(page, MID_ATLANTIC)
  await page.waitForTimeout(500)
  await expect(panel(page)).toHaveCount(0)

  await opened(page, '/world/philosophy?year=1450&at=16.77,-3')
  await expect(panel(page)).toBeVisible()
  await look(page, MID_ATLANTIC, 3)
  await press(page, MID_ATLANTIC)
  await expect(panel(page)).toHaveCount(0)
})

test('a double press zooms and asks nothing', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450')
  await look(page, TIMBUKTU)
  const { x, y } = await spot(page, TIMBUKTU)
  await page.mouse.dblclick(x, y)
  await expect.poll(() => page.evaluate(() => (window as unknown as Handles).__map.getZoom())).toBeGreaterThan(4.5)
  await expect(panel(page)).toHaveCount(0)
})

test('from the keyboard: the middle of the map, and back to it', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450')
  await look(page, TIMBUKTU)
  await page.keyboard.press('Tab')
  await page.locator('.maplibregl-canvas').first().focus()
  await expect(page.locator('.ground-aim')).toBeVisible()
  await expect(page.locator('.maplibregl-canvas').first()).toHaveAttribute('aria-description', /Enter tells who held/)

  await page.keyboard.press('Enter')
  await expect(panel(page)).toBeFocused()
  await expect(page.locator('.ground-aim')).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(page.locator('.ground__close')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.locator('.maplibregl-canvas').first()).toBeFocused()

  await look(page, MID_ATLANTIC, 3)
  await page.keyboard.press('Enter')
  await expect(page.locator('.ground-answer')).toHaveText('No land is drawn in the middle of the map.')
  await expect(panel(page)).toHaveCount(0)
})

test('from a figure’s panel, and Back returns to them', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1780&entity=immanuel-kant')
  await page.getByRole('button', { name: 'Who held this ground' }).click()
  await expect(panel(page)).toBeFocused()
  await expect(page.locator('.panel')).toHaveCount(0)
  await expect(page).toHaveURL(/at=/)
  await expect(page).not.toHaveURL(/entity=/)
  await expectInTheClear(page)

  // And the other way: whoever stood here is a step on, not a replacement.
  await panel(page).getByRole('button', { name: 'Immanuel Kant' }).click()
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Immanuel Kant')
  await expect(panel(page)).toHaveCount(0)
  await page.goBack()
  await expect(panel(page)).toBeVisible()
  await expect(page.locator('.panel')).toHaveCount(0)
  await page.goBack()
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Immanuel Kant')
  await expect(panel(page)).toHaveCount(0)
})

test('Plato, whom the maps leave in the sea, is answered from the nearest shore', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380&entity=plato')
  await page.getByRole('button', { name: 'Who held this ground' }).click()
  await expect(current(page)).toContainText('Greek city-states')
  await expect(page.locator('.ground__ashore')).toHaveText(
    'On 46 of 48 maps, read from the nearest shore, up to 42 km away.',
  )
  await expect(panel(page)).not.toContainText('Nothing drawn here')
  // Where he stood, not where the shore is.
  await expect(page).toHaveURL(/at=37\.98,23\.73$/)
  await expectInTheClear(page)
  const { x, y } = await spot(page, ATHENS)
  const box = (await mark(page).boundingBox())!
  expect(Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y)).toBeLessThan(3)
})

test('a press just off a coast asks, from near or far, and by keyboard', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450')
  for (const zoom of [3, 6]) {
    await look(page, ATHENS, zoom)
    await press(page, ATHENS)
    await expect(page.locator('.ground__ashore')).toBeVisible()
    await expect(current(page)).toContainText('Byzantine Empire')
    await page.keyboard.press('Escape')
    await expect(panel(page)).toHaveCount(0)
  }

  // The cross is in the middle of what is clear, which is not the map's own.
  await look(page, ATHENS, 6)
  await page.locator('.maplibregl-canvas').first().focus()
  const aim = (await page.locator('.ground-aim').boundingBox())!
  const city = await spot(page, ATHENS)
  const shifted = await page.evaluate(([dx, dy]) => {
    const { __map } = window as unknown as Handles
    const middle = __map.project([__map.getCenter().lng, __map.getCenter().lat])
    const { lng, lat } = __map.unproject([middle.x - dx, middle.y - dy])
    return [lng, lat] as [number, number]
  }, [aim.x + aim.width / 2 - city.x, aim.y + aim.height / 2 - city.y])
  await look(page, shifted, 6)
  await page.keyboard.press('Enter')
  await expect(page.locator('.ground__ashore')).toBeVisible()
})

test('is not offered on an island the maps leave out, beside somebody else’s coast', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-300&entity=epicurus')
  await expect(page.locator('.panel')).toBeVisible()
  await page.waitForTimeout(1_000)
  await expect(page.getByRole('button', { name: 'Who held this ground' })).toHaveCount(0)
})

test('a pin, a cluster and an open figure are not bare land', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380')
  await page.locator('.pin').first().click()
  await expect(page.locator('.panel')).toBeVisible()
  await page.waitForTimeout(500)
  await expect(panel(page)).toHaveCount(0)

  // The first press on the map puts the figure away, as it always has.
  await look(page, [90, 55], 3)
  await press(page, [90, 55])
  await expect(page.locator('.panel')).toHaveCount(0)
  await page.waitForTimeout(500)
  await expect(panel(page)).toHaveCount(0)
  await press(page, [90, 55])
  await expect(panel(page)).toBeVisible()

  const cluster = page.locator('.cluster').first()
  await opened(page, '/world/mythology?year=-500')
  await expect(cluster).toBeVisible()
  await cluster.click()
  await page.waitForTimeout(500)
  await expect(panel(page)).toHaveCount(0)
})

test('a press is dropped for a pin or a cluster pressed straight after it', async ({ page }) => {
  await opened(page, '/world/mythology?year=-500')
  await look(page, [90, 40], 2.5)
  const { x, y } = await spot(page, [90, 58])
  const box = (await page.locator('.cluster').first().boundingBox())!
  await page.mouse.click(x, y)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await settled(page)
  await page.waitForTimeout(500)
  await expect(panel(page)).toHaveCount(0)

  await opened(page, '/world/philosophy?year=-380')
  await look(page, [90, 40], 2.5)
  const land = await spot(page, [90, 58])
  const pin = (await page.locator('.pin__dot').last().boundingBox())!
  await page.mouse.click(land.x, land.y)
  await page.mouse.click(pin.x + pin.width / 2, pin.y + pin.height / 2)
  await expect(page.locator('.panel')).toBeVisible()
  await page.waitForTimeout(500)
  await expect(page.locator('.panel')).toBeVisible()
  await expect(panel(page)).toHaveCount(0)
})

test('on a split map a press asks about both years at once', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1914&beside=1920')
  await expect(page.locator('.compare__line')).toBeVisible({ timeout: 20_000 })
  await look(page, [20, 48], 4)
  // The left half has the timeline. This is the right, which takes it.
  const { x, y } = await spot(page, [24, 50])
  await page.mouse.click(x, y)
  await expect(panel(page)).toBeVisible()
  await expect(page.locator('.ground__now')).toHaveCount(2)
  await expect(current(page)).toContainText('Right side, 1920 CE')
  await expect(panel(page)).toContainText('Left side, 1914 CE')
  await expect(mark(page)).toHaveCount(2)
  await expect(page).toHaveURL(/year=1914&beside=1920&at=/)

  await panel(page).locator('button.ground__row').last().click()
  await expect(page).toHaveURL(/year=1914&beside=(19[3-9]|20)\d+&at=/)
  const split = page.url()
  // Closing keeps both years.
  await page.locator('.ground__close').click()
  await expect(panel(page)).toHaveCount(0)
  await expect(page).toHaveURL(split.replace(/&at=.*/, ''))
  await expect(page.locator('.compare__line')).toBeVisible()
})

test('splitting the map keeps the place open', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1914&at=48.21,16.37')
  await expect(panel(page)).toBeVisible()
  await page.getByRole('button', { name: /compare/i }).click()
  await expect(page.locator('.compare__line')).toBeVisible({ timeout: 20_000 })
  await expect(page.locator('.ground__now')).toHaveCount(2)
  await expect(page).toHaveURL(/beside=.*&at=48\.21,16\.37$/)
  await page.goBack()
  await expect(page.locator('.compare__line')).toHaveCount(0)
  await expect(panel(page)).toBeVisible()
})

test('a place closed on a split map stays closed when the split goes', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1914&at=48.21,16.37')
  await expect(panel(page)).toBeVisible()
  await page.getByRole('button', { name: /compare/i }).click()
  await expect(page.locator('.compare__line')).toBeVisible({ timeout: 20_000 })
  await page.locator('.ground__close').click()
  await expect(panel(page)).toHaveCount(0)

  await page.getByRole('button', { name: /stop comparing/i }).click()
  await expect(page.locator('.compare__line')).toHaveCount(0)
  await expect(page).toHaveURL(/\?year=1914$/)
  await expect(panel(page)).toHaveCount(0)
})

test('a tour and a followed life are not interrupted', async ({ page }) => {
  await opened(page, '/world/philosophy?entity=plato&stage=2')
  await expect(page.locator('.life__count')).toHaveText('Stage 2 of 10')
  await settled(page)
  await press(page, [20, 50])
  await page.waitForTimeout(500)
  await expect(page.locator('.life__count')).toHaveText('Stage 2 of 10')
  await expect(panel(page)).toHaveCount(0)

  await page.goto('/world/tours')
  await page.locator('main a[href*="/world/tours/"]').first().click()
  await expect(page.locator('.tour')).toBeVisible({ timeout: 30_000 })
  await settled(page)
  const url = page.url()
  await page.locator('.maplibregl-canvas').first().focus()
  await page.keyboard.press('Enter')
  await look(page, [90, 55], 3)
  await press(page, [90, 55])
  await press(page, [90, 55])
  await page.waitForTimeout(500)
  await expect(panel(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Who held this ground' })).toHaveCount(0)
  expect(page.url()).toBe(url)
})

test('changing atlas keeps the place, which belongs to no pack', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450&at=48.21,16.37')
  await expect(panel(page)).toBeVisible()
  await page.getByRole('radio', { name: 'Mythology' }).click()
  await expect(page).toHaveURL(/\/world\/mythology\?year=1450&at=48\.21,16\.37$/)
  await expect(current(page)).toContainText('Holy Roman Empire')
})

test('a place that would not load can be asked for again', async ({ page }) => {
  await opened(page, '/world/philosophy?year=1450')
  await look(page, TIMBUKTU)
  await page.route('**/*.pmtiles', (route) => route.abort())
  await press(page, TIMBUKTU)
  await expect(panel(page).getByRole('alert')).toContainText('did not load')
  await page.unroute('**/*.pmtiles')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(current(page)).toBeVisible()
})

test.describe('by touch, on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('a tap asks, and the place stays above the sheet', async ({ page }) => {
    await opened(page, '/world/philosophy?year=1450')
    await look(page, TIMBUKTU)
    const { x, y } = await spot(page, TIMBUKTU)
    await page.touchscreen.tap(x, y)
    await expect(panel(page)).toBeVisible()
    await expectInTheClear(page)
    await page.locator('button.ground__row').last().tap()
    await expect(year(page)).not.toHaveText('1450 CE')
    await expectInTheClear(page)
    await page.goBack()
    await expect(panel(page)).toHaveCount(0)
  })

  test('an address opens with its point in sight', async ({ page }) => {
    await opened(page, '/world/philosophy?year=1450&at=-13.52,-71.98')
    await expect(current(page)).toBeVisible()
    await expectInTheClear(page)
  })
})
