import { expect, test, type Page } from '@playwright/test'

/**
 * Following a life, used the way a reader does: opened from someone's panel,
 * stepped through, wandered away from and come back to. What a journey may say
 * is `src/lives/*.test.ts`'s business.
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

const card = (page: Page) => page.locator('.life')
const count = (page: Page) => page.locator('.life__count')
const year = (page: Page) => page.getByTestId('year-readout')
const here = (page: Page) => page.locator('.life-stop[data-current="true"]')
const next = (page: Page) => page.getByRole('button', { name: 'Next stage' })

/** The current stage's mark, and its name, are painted with nothing over them. */
async function expectInTheClear(page: Page) {
  await still(page)
  for (const part of ['.life-stop__dot', '.life-stop__label']) {
    const covered = await here(page).locator(part).evaluate((element) => {
      const r = element.getBoundingClientRect()
      const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2]
      return document.elementsFromPoint(x, y).some((hit) => hit.closest('[data-layout]') !== null)
        || r.left < 0 || r.top < 0 || r.right > window.innerWidth || r.bottom > window.innerHeight
    })
    expect(covered, `${part} is under something`).toBe(false)
  }
}

test('is offered only by a figure who has a journey', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380&entity=democritus')
  await expect(page.locator('.panel')).toBeVisible()
  await expect(page.locator('.life-offer')).toHaveCount(0)
})

test('goes stage by stage, with the year, the map and the address', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380&entity=plato')
  await page.getByRole('button', { name: /Follow this life/ }).click()

  await expect(card(page)).toBeFocused()
  await expect(page.locator('.panel')).toHaveCount(0)
  await expect(count(page)).toHaveText('Stage 1 of 10')
  // He is not twenty yet, so the pack has no pin for him. The journey stands.
  await expect(year(page)).toHaveText('428 BCE')
  await expect(here(page)).toHaveText('Athens')
  await expect(page).toHaveURL(/entity=plato&stage=1$/)

  await next(page).click()
  await expect(count(page)).toHaveText('Stage 2 of 10')
  await expect(here(page)).toHaveText('Megara')
  await expect(page).toHaveURL(/stage=2$/)
  await expectInTheClear(page)
  await expect(page.locator('.pin[aria-label^="Plato,"]')).toHaveCount(0)

  await page.keyboard.press('ArrowRight')
  await expect(count(page)).toHaveText('Stage 3 of 10')
  await page.keyboard.press('ArrowLeft')
  await expect(count(page)).toHaveText('Stage 2 of 10')
})

test('Back undoes a step, and then the journey', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380&entity=plato')
  await page.getByRole('button', { name: /Follow this life/ }).click()
  await next(page).click()
  await expect(page).toHaveURL(/stage=2$/)

  await page.goBack()
  await expect(count(page)).toHaveText('Stage 1 of 10')
  await expect(year(page)).toHaveText('428 BCE')
  await page.goBack()
  await expect(card(page)).toHaveCount(0)
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Plato')
  await expect(year(page)).toHaveText('380 BCE')
  await page.goForward()
  await expect(count(page)).toHaveText('Stage 1 of 10')
})

test('an address opens on its stage, and survives a reload', async ({ page }) => {
  await opened(page, '/world/philosophy?entity=plato&stage=5')
  await expect(count(page)).toHaveText('Stage 5 of 10')
  await expect(year(page)).toHaveText('387 BCE')
  await expect(here(page)).toHaveText('Syracuse, Sicily')
  await expectInTheClear(page)
  await page.reload()
  await expect(count(page)).toHaveText('Stage 5 of 10', { timeout: 30_000 })
})

for (const stage of ['99', '0', '-1', '1e1', '<b>']) {
  test(`a stage of ${stage} is ignored`, async ({ page }) => {
    await opened(page, `/world/philosophy?year=-380&entity=plato&stage=${encodeURIComponent(stage)}`)
    await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Plato')
    await expect(card(page)).toHaveCount(0)
  })
}

test('a journey that arrives malformed is refused, and can be asked for again', async ({ page }) => {
  await page.route('**/life.json', (route) => route.fulfill({ json: { pack: 'philosophy', entity: 'plato', stages: [] } }))
  await opened(page, '/world/philosophy?entity=plato&stage=1')
  await expect(card(page).getByRole('alert')).toContainText('did not load')
  await page.unroute('**/life.json')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(count(page)).toHaveText('Stage 1 of 10')
})

test('the reader can wander off in time and come back', async ({ page }) => {
  await opened(page, '/world/philosophy?entity=plato&stage=5')
  await expect(count(page)).toHaveText('Stage 5 of 10')
  const slider = page.getByRole('slider').first()
  await slider.focus()
  // The timeline keeps its own arrow keys.
  await page.keyboard.press('ArrowRight')
  await expect(count(page)).toHaveText('Stage 5 of 10')
  await expect(page.locator('.life__away')).toBeVisible()
  await page.getByRole('button', { name: 'Back to 387 BCE' }).click()
  await expect(year(page)).toHaveText('387 BCE')
  await expect(page.locator('.life__away')).toHaveCount(0)
})

test('Escape returns to the panel, at a year that has a pin', async ({ page }) => {
  await opened(page, '/world/philosophy?entity=plato&stage=1')
  await expect(count(page)).toHaveText('Stage 1 of 10')
  await page.keyboard.press('Escape')
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Plato')
  await expect(year(page)).toHaveText('408 BCE')
  await expect(page.locator('.life-stop')).toHaveCount(0)
  await expect(page).not.toHaveURL(/stage/)
})

test('changing atlas ends the journey', async ({ page }) => {
  await opened(page, '/world/philosophy?entity=plato&stage=2')
  await expect(count(page)).toHaveText('Stage 2 of 10')
  await page.getByRole('radio', { name: 'Mythology' }).click()
  await expect(card(page)).toHaveCount(0)
  await expect(page).not.toHaveURL(/stage/)
  // And Back brings the atlas and the stage back together.
  await page.goBack()
  await expect(count(page)).toHaveText('Stage 2 of 10')
  await expect(page.getByRole('radio', { name: 'Philosophy' })).toBeChecked()
  await expect(year(page)).toHaveText('399 BCE')
})

test('playing moves on by itself, and a step by hand stops it', async ({ page }) => {
  await opened(page, '/world/philosophy?entity=plato&stage=1')
  await page.locator('.life').getByRole('button', { name: 'Play' }).click()
  await expect(count(page)).toHaveText('Stage 2 of 10', { timeout: 20_000 })
  await next(page).click()
  await expect(page.locator('.life').getByRole('button', { name: 'Play' })).toHaveAttribute('aria-pressed', 'false')
})

test('an uncertain leg is explained in words', async ({ page }) => {
  await opened(page, '/world/philosophy?entity=plato&stage=3')
  await expect(page.locator('.life__certainty')).toContainText('Disputed.')
  await expect(card(page)).toContainText('The line here is dotted')
})

test('reduced motion draws the road at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await opened(page, '/world/philosophy?entity=plato&stage=4')
  await next(page).click()
  await expect(count(page)).toHaveText('Stage 5 of 10')
  await expect(here(page)).toHaveText('Syracuse, Sicily')
  await expectInTheClear(page)
})

test('opening someone else ends the journey', async ({ page }) => {
  await opened(page, '/world/philosophy?entity=plato&stage=5')
  await expect(count(page)).toHaveText('Stage 5 of 10')
  await still(page)
  await page.locator('.pin[aria-label^="Democritus,"]').click()
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Democritus')
  await expect(card(page)).toHaveCount(0)
  await expect(page.locator('.life-stop')).toHaveCount(0)
})

test('a closer plate offers only a journey that stays on it', async ({ page }) => {
  await opened(page, '/india/philosophy?entity=adi-shankara&stage=2')
  await expect(count(page)).toHaveText('Stage 2 of 10')
  await expectInTheClear(page)
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the stage stays above the card', async ({ page }) => {
    await opened(page, '/world/philosophy?entity=plato&stage=4')
    for (const stage of [4, 5, 6]) {
      await expect(count(page)).toHaveText(`Stage ${stage} of 10`)
      await expectInTheClear(page)
      await next(page).click()
    }
  })
})

test.describe('without a map', () => {
  test.use({ javaScriptEnabled: false })

  test('the figure’s page lists every stage with its sources', async ({ page }) => {
    await page.goto('/world/philosophy/plato')
    const stages = page.locator('.life-stages__list > li')
    await expect(stages).toHaveCount(10)
    for (const stage of await stages.all()) {
      await expect(stage.locator('.life-sources a[href^="https://"]').first()).toBeVisible()
    }
    await expect(page.getByRole('link', { name: 'Follow it on the map' }))
      .toHaveAttribute('href', '/world/philosophy?entity=plato&stage=1')
  })

  test('the landing page lists whose lives can be followed', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('#lives a')).toHaveCount(10)
    await expect(page.locator('.section--coming')).not.toContainText('Follow a life')
  })
})

test('a journey takes over a split map, and Back returns to the split', async ({ page }) => {
  await page.goto('/world/philosophy?year=-380&beside=-350&entity=plato')
  await expect(page.locator('.compare__line')).toBeVisible({ timeout: 20_000 })

  await page.getByRole('button', { name: /follow/i }).click()
  await expect(page).toHaveURL(/entity=plato&stage=1$/)
  await expect(page.locator('.compare__line')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /compare/i })).toHaveCount(0)

  await page.goBack()
  await expect(page.locator('.compare__line')).toBeVisible()
  await expect(page).toHaveURL(/beside=-350/)
  await expect(page).not.toHaveURL(/stage=/)
})
