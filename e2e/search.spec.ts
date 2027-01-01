import { expect, test, type Locator, type Page } from '@playwright/test'

/**
 * Search, used the way a reader does: by typing, and by looking at where the
 * map ends up. What matches what is `src/search/*.test.ts`'s business.
 */

async function opened(page: Page, url: string) {
  await page.goto(url)
  await expect(page.locator('.curtain[data-done="true"]')).toHaveCount(1, { timeout: 30_000 })
}

async function still(page: Page) {
  for (let i = 0; i < 2; i += 1) {
    await page.waitForFunction(() => {
      const map = (window as unknown as { __map?: { isMoving(): boolean } }).__map
      return map !== undefined && !map.isMoving()
    })
    await page.waitForTimeout(250)
  }
}

const field = (page: Page) => page.getByRole('combobox', { name: 'Search this atlas' })
const year = (page: Page) => page.getByTestId('year-readout')

async function search(page: Page, text: string) {
  await page.keyboard.press('/')
  await expect(field(page)).toBeFocused()
  await field(page).fill(text)
  await expect(page.getByRole('option').first()).toBeVisible()
}

async function box(locator: Locator) {
  const b = (await locator.boundingBox())!
  return { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height }
}

/** The selected figure's own mark is painted on top, with nothing over it. */
async function expectInTheClear(page: Page, name: string) {
  const mark = page.locator(`.pin[aria-label^="${name},"] .pin__dot, .cluster[data-active="true"]`).first()
  await expect(mark).toBeVisible()
  const { left, top, right, bottom } = await box(mark)
  const onTop = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.closest('.pin, .cluster') !== null,
    [(left + right) / 2, (top + bottom) / 2],
  )
  expect(onTop, `${name} is under something`).toBe(true)
}

test('a figure in another pack, by a plain spelling, from the wrong century', async ({ page }) => {
  await opened(page, '/world/mythology')
  await search(page, 'hypatia')
  await page.keyboard.press('Enter')

  const panel = page.locator('.panel')
  await expect(panel).toHaveAttribute('aria-label', 'Hypatia')
  await expect(panel).toBeFocused()
  await expect(year(page)).toHaveText('398 CE')
  await expect(page.getByRole('radio', { name: 'Philosophy' })).toBeChecked()
  await expect(field(page)).toHaveCount(0)
  await still(page)
  await expectInTheClear(page, 'Hypatia')

  // The address says so too, so this can be shared like any other view.
  await expect(page).toHaveURL(/\/world\/philosophy\?year=398&entity=hypatia$/)
})

test('a figure at the edge of the map is brought out from under the panel', async ({ page }) => {
  await opened(page, '/world/philosophy')
  await search(page, 'taniwha')
  await page.keyboard.press('Enter')
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Taniwha')
  await still(page)
  await expectInTheClear(page, 'Taniwha')
})

test('a place lists who was there, whichever pack they are in', async ({ page }) => {
  await opened(page, '/world/philosophy')
  await search(page, 'athens')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'Athens: 3 figures' })).toBeVisible()
  await page.getByRole('option', { name: /^Athena/ }).click()
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Athena')
})

test('a typed year moves the timeline and leaves the map alone', async ({ page }) => {
  await opened(page, '/world/philosophy')
  const centre = () => page.evaluate(() =>
    (window as unknown as { __map: { getCenter(): { toString(): string } } }).__map.getCenter().toString())
  await still(page)
  const before = await centre()
  await search(page, '1175')
  await page.keyboard.press('Enter')
  await expect(year(page)).toHaveText('1175 CE')
  expect(await centre()).toBe(before)
})

test('a layer is lit at a year it draws, and a tour is opened', async ({ page }) => {
  await opened(page, '/world/mythology')
  await search(page, 'silk road')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('layer-count')).toHaveText('1')
  await expect(year(page)).toHaveText('660 CE')
  await expect.poll(() => page.evaluate(() => {
    const map = (window as unknown as { __map: { getStyle(): { layers: { id: string; layout?: { visibility?: string } }[] } } }).__map
    return map.getStyle().layers.find((layer) => layer.id.includes('silk-road'))?.layout?.visibility
  })).toBe('visible')

  await search(page, 'gods grew quiet')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/world\/tours\/gods-grew-quiet/)
  // And there it stands down, shortcut and all.
  await expect(page.locator('.tour')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Search this atlas' })).toHaveCount(0)
  await page.keyboard.press('/')
  await expect(field(page)).toHaveCount(0)
})

test('one Escape puts away search and leaves the open figure open', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380&entity=plato')
  await expect(page.locator('.panel')).toBeVisible()
  await page.getByRole('button', { name: 'Search this atlas' }).click()
  await expect(field(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(field(page)).toHaveCount(0)
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Plato')
  await expect(page.getByRole('button', { name: 'Search this atlas' })).toBeFocused()
})

test('the index is fetched on first open, not before, and searches only the plate', async ({ page }) => {
  const asked: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/search.json')) asked.push(new URL(request.url()).pathname)
  })
  await opened(page, '/india/philosophy')
  expect(asked).toEqual([])
  await search(page, 'nagarjuna')
  expect(asked).toEqual(['/india/search.json'])
  await field(page).fill('hypatia')
  await expect(page.locator('.search__status')).toHaveText('Nothing on this map is called “hypatia”.')
})

test('the index is a static document, and only for regions there are', async ({ request }) => {
  const found = await request.get('/world/search.json')
  expect(found.status()).toBe(200)
  expect(found.headers()['content-type']).toContain('application/json')
  expect((await request.get('/atlantis/search.json')).status()).toBe(404)
})

for (const [width, height] of [[1440, 900], [1024, 768], [390, 844]] as const) {
  test(`search covers nothing else at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await opened(page, '/india/mythology')
    await page.getByRole('button', { name: 'Search this atlas' }).click()
    await field(page).fill('an')
    await expect(page.getByRole('option').first()).toBeVisible()
    await page.waitForTimeout(300)

    const mine = await box(page.locator('.search'))
    expect(mine.left).toBeGreaterThanOrEqual(0)
    expect(mine.right).toBeLessThanOrEqual(width)
    for (const selector of ['.atlas__trail', '.pack-switcher__row', '.atlas__chrome', '.timeline']) {
      const other = await box(page.locator(selector))
      const covers = Math.min(mine.right, other.right) > Math.max(mine.left, other.left) &&
        Math.min(mine.bottom, other.bottom) > Math.max(mine.top, other.top)
      expect(covers, `search over ${selector}`).toBe(false)
    }
    // Nor does the corner it opens from run into the one opposite.
    expect((await box(page.locator('.atlas__trail'))).right)
      .toBeLessThan((await box(page.locator('.atlas__chrome'))).left)

    await field(page).fill('nagarjuna')
    await page.keyboard.press('Enter')
    await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Nāgārjuna')
    await still(page)
    await expectInTheClear(page, 'Nāgārjuna')
  })
}

test('on a phone the figure chosen takes the focus, not the button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/world/philosophy')
  await expect(page.locator('[data-done="true"]')).toBeAttached({ timeout: 30_000 })
  await page.keyboard.press('/')
  await page.getByRole('combobox').fill('laozi')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Laozi' })).toBeFocused()
})
