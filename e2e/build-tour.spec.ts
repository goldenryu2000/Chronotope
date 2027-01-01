import { deflateRawSync } from 'node:zlib'
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test'

/**
 * A tour made by a reader, from the first stop to somebody else opening it.
 *
 * The second half is about strangers. Anyone can write a link to this page, and
 * nothing in one may crash it, run, or pass for something we said.
 */

// One at a time, for the reason compare.spec.ts gives.
test.describe.configure({ mode: 'default' })

const LABEL = 'Written by a reader, not by Chronotope'
const SHARED = '/world/tours/shared'
const key = 'chronotope:tour:1:world'

const row = (change: Record<number, unknown> = {}) => {
  const values: unknown[] = ['philosophy', -380, 'plato', 23.7, 38, 4.5, [], 'The garden', 'Outside the walls.']
  for (const [at, value] of Object.entries(change)) values[Number(at)] = value
  return values
}
const second = row({ 1: -500, 2: 'confucius', 3: 117, 4: 35.6, 7: 'The teacher', 8: 'Nobody hires him.' })
const linkTo = (stops: unknown[], title = 'Two teachers', stop = 1) =>
  `${SHARED}#1z.${deflateRawSync(JSON.stringify([title, stops])).toString('base64url')}.${stop}`

async function up(page: Page) {
  await expect(page.locator('.curtain[data-done="true"]')).toHaveCount(1, { timeout: 30_000 })
}
async function opened(page: Page, url: string) {
  await page.goto(url)
  await up(page)
}
const addStop = (page: Page) => page.getByRole('button', { name: 'Add stop' })
const rows = (page: Page) => page.locator('.builder__name')

/** Two stops, each added from the atlas the way a reader meets it. */
async function twoStops(page: Page) {
  await opened(page, '/world/philosophy?year=-380&entity=plato#build')
  await addStop(page).click()
  await page.getByRole('button', { name: 'Search this atlas' }).click()
  await page.locator('.search__input').fill('confucius')
  await page.locator('.search__option').first().click()
  await expect(page.locator('#builder-here')).toContainText('Confucius')
  await addStop(page).click()
  await expect(rows(page)).toHaveText(['Plato', 'Confucius'])
}

async function shareLink(page: Page, context: BrowserContext) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await expect(page.locator('.builder__shared')).toContainText('Link copied')
  return page.evaluate(() => navigator.clipboard.readText())
}

test('a tour is built, written, reordered, kept over a reload, shared, and opened by somebody else', async ({ page, context, browser }) => {
  test.setTimeout(90_000)
  await twoStops(page)

  await page.getByRole('button', { name: 'Move Confucius earlier' }).click()
  await expect(rows(page)).toHaveText(['Confucius', 'Plato'])
  await expect(page.locator('.builder__said')).toContainText('Confucius is stop 1 of 2')

  await page.getByRole('button', { name: 'Edit stop 2: Plato' }).click()
  await page.getByRole('textbox', { name: 'Title' }).fill('The garden')
  await page.getByRole('textbox', { name: 'Story' }).fill('Outside the walls.\n\nSee https://example.com')
  await page.getByRole('button', { name: 'All stops' }).click()
  await page.getByRole('textbox', { name: 'Name of the tour' }).fill('Two teachers')

  await page.reload()
  await up(page)
  // Put away after a reload, with its button saying what is in it.
  await expect(page.locator('.builder')).toHaveCount(0)
  await page.getByRole('button', { name: 'Your tour, 2 stops' }).click()
  await expect(rows(page)).toHaveText(['Confucius', 'The garden'])
  await expect(page.getByRole('textbox', { name: 'Name of the tour' })).toHaveValue('Two teachers')

  const url = await shareLink(page, context)
  expect(url).toMatch(/\/world\/tours\/shared#1z\.[\w-]+\.1$/)

  const other = await browser.newContext()
  const reader = await other.newPage()
  const requests: string[] = []
  reader.on('request', (request) => requests.push(request.url() + (request.postData() ?? '') + (request.headers().referer ?? '')))
  await opened(reader, url)
  const card = reader.locator('.tour')
  await expect(card).toContainText('Two teachers')
  await expect(card).toContainText('Stop 1 of 2')
  await expect(card).toContainText(LABEL)
  await expect(reader.locator('.panel')).toHaveAttribute('aria-label', 'Confucius')

  await reader.getByRole('button', { name: 'Next stop' }).click()
  await expect(card).toContainText('The garden')
  await expect(card).toContainText(LABEL)
  await expect(reader.locator('.panel')).toHaveAttribute('aria-label', 'Plato')
  // Words, and not a link.
  await expect(card).toContainText('https://example.com')
  await expect(card.locator('a[href*="example.com"]')).toHaveCount(0)
  // None of it went anywhere.
  const packed = url.split('#')[1].split('.')[1]
  expect(requests.filter((request) => request.includes(packed.slice(0, 40)))).toEqual([])
  await other.close()
})

test('preview is the same link, and Back returns to the builder', async ({ page }) => {
  await twoStops(page)
  await page.getByRole('link', { name: 'Preview' }).click()
  await expect(page).toHaveURL(/shared#1z/)
  await up(page)
  await expect(page.locator('.tour')).toContainText(LABEL)
  await expect(page.getByRole('link', { name: 'Keep editing' })).toBeVisible()
  await page.goBack()
  await expect(rows(page)).toHaveText(['Plato', 'Confucius'])
})

test('a removed stop can be put back, and so can a whole tour', async ({ page }) => {
  await twoStops(page)
  await page.getByRole('button', { name: 'Edit stop 1: Plato' }).click()
  await page.getByRole('button', { name: 'Remove stop' }).click()
  await expect(rows(page)).toHaveText(['Confucius'])
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(rows(page)).toHaveText(['Plato', 'Confucius'])
  await page.getByRole('button', { name: 'Delete this tour' }).click()
  await expect(rows(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(rows(page)).toHaveCount(2)
})

test('a view of nothing cannot be added, and a lit layer can', async ({ page }) => {
  await opened(page, '/world/philosophy?year=200#build')
  await expect(addStop(page)).toBeDisabled()
  await expect(page.locator('#builder-here')).toContainText('Open someone on the map or light a layer')
  await page.locator('.layers__toggle').click()
  await page.locator('.layers__item', { hasText: 'Silk Road' }).click()
  await page.locator('.layers__toggle').click()
  await expect(page.locator('#builder-here')).toContainText('Silk Road')
  await addStop(page).click()
  await expect(rows(page)).toHaveCount(1)
})

test('a stop can be made from a split map and from a followed life', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380&beside=-350&entity=plato#build')
  await addStop(page).click()
  await expect(rows(page)).toHaveText(['Plato'])
  await opened(page, '/world/philosophy?entity=confucius&stage=3#build')
  await expect(page.locator('.life')).toBeVisible()
  await expect(page.locator('#builder-here')).toContainText('not the journey')
  await addStop(page).click()
  await expect(rows(page)).toHaveText(['Plato', 'Confucius'])
  // Going to a stop ends the journey.
  await page.getByRole('button', { name: 'Edit stop 1: Plato' }).click()
  await expect(page.locator('.life')).toHaveCount(0)
  await expect(page.locator('.panel')).toHaveAttribute('aria-label', 'Plato')
})

test('the whole of it works from the keyboard', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380&entity=plato')
  await page.locator('.build-button').focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.builder')).toBeFocused()
  await expect(addStop(page)).toBeEnabled()
  await addStop(page).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(rows(page)).toHaveCount(2)

  const later = page.getByRole('button', { name: 'Move Plato later' }).first()
  await later.focus()
  await page.keyboard.press('Enter')
  // Still on the stop that moved, at the end it reached.
  await expect(page.locator('.builder__stop').nth(1).locator('[data-by="1"]')).toBeFocused()

  await page.getByRole('button', { name: 'Edit stop 1: Plato' }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused()
  await page.keyboard.type('Typed /k')
  await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue('Typed /k')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Edit stop 1: Typed /k' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.builder')).toHaveCount(0)
  await expect(page.locator('.build-button')).toBeFocused()
  // One press put away one thing.
  await expect(page.locator('.panel')).toBeVisible()
})

test('a browser that refuses the clipboard shows the link', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } })
  })
  await twoStops(page)
  await page.getByRole('button', { name: 'Share', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'The link to your tour, to copy' })).toHaveValue(/shared#1z/)
})

test('a browser that refuses storage says so, and everything else works', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new Error('blocked') }
  })
  await opened(page, '/world/philosophy?year=-380&entity=plato#build')
  await addStop(page).click()
  await expect(page.locator('.builder__foot')).toContainText('not letting us save')
  await expect(rows(page)).toHaveCount(1)
})

test('the index page leads to the builder', async ({ page }) => {
  await page.goto('/india/tours')
  await page.getByRole('link', { name: 'Start a tour' }).click()
  await expect(page).toHaveURL(/\/india\/[a-z]+/)
  await expect(page.locator('.builder')).toBeVisible({ timeout: 30_000 })
})

test('stops of a shared tour are steps in the history, and a reload keeps the place', async ({ page }) => {
  await page.goto('/world/tours')
  await opened(page, linkTo([row(), second]))
  await page.getByRole('button', { name: 'Next stop' }).click()
  await expect(page).toHaveURL(/\.2$/)
  await page.reload()
  await up(page)
  await expect(page.locator('.tour')).toContainText('The teacher')
  await page.goBack()
  await expect(page.locator('.tour')).toContainText('The garden')
  await page.goBack()
  await expect(page).toHaveURL(/\/world\/tours$/)
})

test('another link pasted into the same tab opens the other tour, and Back returns', async ({ page }) => {
  await opened(page, linkTo([row(), second]))
  await page.evaluate(() => { (window as unknown as { same: boolean }).same = true })
  await page.getByRole('button', { name: 'Next stop' }).click()
  // The router writes the address again a moment after we do, and nobody can
  // paste a link in less time than that.
  await expect(page).toHaveURL(/\.2$/)
  await page.waitForTimeout(1500)
  await page.evaluate((hash) => { window.location.hash = hash }, linkTo([second, row()], 'The other one').split('#')[1])
  await expect(page.locator('.tour')).toContainText('The other one')
  await expect(page.locator('.tour')).toContainText('Stop 1 of 2')
  await page.getByRole('button', { name: 'Next stop' }).click()
  await expect(page.locator('.tour')).toContainText('The garden')
  await page.goBack()
  await expect(page.locator('.tour')).toContainText('The teacher')
  await page.goBack()
  await expect(page.locator('.tour')).toContainText('Two teachers')
  await expect(page.locator('.tour')).toContainText('Stop 2 of 2')
  // All of that on one page, with nothing loaded again.
  expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true)
})

test('opening a tour leaves a draft alone, and copying it asks first', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380&entity=plato#build')
  await addStop(page).click()
  const draft = await page.evaluate((name) => localStorage.getItem(name), key)
  await opened(page, linkTo([row(), second]))
  expect(await page.evaluate((name) => localStorage.getItem(name), key)).toBe(draft)

  await page.getByRole('button', { name: 'Copy and edit' }).click()
  await expect(page.locator('.tour')).toContainText('This replaces your own tour of 1 stop')
  await page.getByRole('button', { name: 'Keep mine' }).click()
  expect(await page.evaluate((name) => localStorage.getItem(name), key)).toBe(draft)

  await page.getByRole('button', { name: 'Copy and edit' }).click()
  await page.getByRole('button', { name: 'Replace it' }).click()
  await expect(rows(page)).toHaveText(['The garden', 'The teacher'], { timeout: 30_000 })
})

test('the page says nothing of the tour to a server or a search engine', async ({ request }) => {
  const html = await (await request.get(SHARED)).text()
  expect(html).toContain('noindex')
  expect(html).not.toContain('rel="canonical"')
  expect(html).toContain('A tour made by a reader')
  expect(await (await request.get('/sitemap.xml')).text()).not.toContain('shared')
})

test.describe('a link somebody else wrote', () => {
  const words = (text: string) => `#1p.${Buffer.from(text).toString('base64url')}.1`
  const good = linkTo([row()]).split('#')[1]
  const cases: [string, string, RegExp][] = [
    ['nothing in it', '', /There is no tour here/],
    ['its end cut off', `#${good.slice(0, 60)}`, /Part of this link is missing/],
    ['not a tour', words('{"a":1}'), /cannot be read/],
    ['noise', '#1z.AAAAAAAA.1', /cannot be read/],
    ['markup', '#<img src=x onerror=alert(1)>', /cannot be read/],
    ['a broken escape', '#%E0%A4%A', /cannot be read/],
    ['a later version', '#7z.AAAA.1', /newer than this page/],
    ['a bomb', `#1z.${deflateRawSync(Buffer.alloc(30_000_000, 32)).toString('base64url')}.1`, /cannot be read/],
    ['a pack that is not here', `#${linkTo([row({ 0: 'no-such-pack' })]).split('#')[1]}`, /no longer fits the map/],
    ['a figure that is not here', `#${linkTo([row({ 2: 'nobody' })]).split('#')[1]}`, /no longer fits the map/],
    ['a layer that is not here', `#${linkTo([row({ 6: ['constructor'] })]).split('#')[1]}`, /no longer fits the map/],
    ['a camera somewhere else', `#${linkTo([row({ 3: -100 })]).split('#')[1]}`, /no longer fits the map/],
  ]
  for (const [name, hash, says] of cases) {
    test(`with ${name} is answered in plain words`, async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('dialog', (dialog) => { errors.push('dialog'); void dialog.dismiss() })
      await page.goto(SHARED + hash)
      await expect(page.getByRole('alert').filter({ hasText: says })).toBeVisible()
      await expect(page.getByRole('link', { name: 'See our guided tours' })).toBeVisible()
      expect(errors).toEqual([])
    })
  }

  test('shows what it can, and says what it left out', async ({ page }) => {
    await opened(page, linkTo([row({ 1: 1500 }), second, row()], 'T', 3))
    await expect(page.locator('.tour')).toContainText('Stop 2 of 2')
    await expect(page.locator('.tour')).toContainText('One stop is left out')
  })

  test('cannot hide the label, run anything, or spill out of its card', async ({ page }) => {
    let dialogs = 0
    page.on('dialog', (dialog) => { dialogs += 1; void dialog.dismiss() })
    const tall = `Z${'\u0321\u0300'.repeat(39)}`
    await opened(page, linkTo([
      row({ 7: tall, 8: '<img src=x onerror=alert(1)><script>alert(2)</script>' + 'W'.repeat(400) }),
    ], 'OFFICIALCHRONOTOPETOUR'.repeat(3)))
    const label = page.locator('.tour__author')
    await expect(label).toHaveText(LABEL)
    expect(await label.evaluate((element) => {
      const box = element.getBoundingClientRect()
      const hit = document.elementFromPoint(box.left + 5, box.top + 5)
      return element === hit
    })).toBe(true)
    await expect(page.locator('.tour img, .tour script')).toHaveCount(0)
    await expect(page.locator('section.tour')).toHaveAttribute('aria-label', /^Written by a reader, not by Chronotope/)
    expect(await page.locator('.tour').evaluate((card) => card.scrollWidth <= card.clientWidth)).toBe(true)
    expect(dialogs).toBe(0)
    await expect(page).toHaveTitle(/^A tour made by a reader/)
  })
})

/** How far a finger can land from a control's middle, each way, and still press it. */
const reach = (control: Locator) => control.evaluate((element) => {
  const box = element.getBoundingClientRect()
  const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2]
  const hits = (dx: number, dy: number) => {
    const hit = document.elementFromPoint(x + dx, y + dy)
    return hit !== null && element.contains(hit)
  }
  let [width, height] = [0, 0]
  for (let d = -40; d <= 40; d += 1) {
    if (hits(d, 0)) width += 1
    if (hits(0, d)) height += 1
  }
  return { width, height }
})
async function expectPressable(control: Locator) {
  await control.scrollIntoViewIfNeeded()
  const found = await reach(control)
  expect(found.width, `${control} across`).toBeGreaterThanOrEqual(39)
  expect(found.height, `${control} down`).toBeGreaterThanOrEqual(43)
}

// A plate inside another has one more way out in the same row, and a long title.
for (const [width, height] of [[360, 640], [390, 844], [430, 932], [844, 390], [667, 375], [768, 1024], [1024, 768], [1280, 800]]) {
  test(`its button stands clear of the title and the ways out at ${width} by ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await opened(page, '/europe/philosophy')
    const box = async (selector: string) => (await page.locator(selector).first().boundingBox())!
    const button = await box('.build-button')
    for (const selector of ['.atlas__trail', '.regions__toggle', '.pack-switcher__row', '.search-button', '.layers__toggle', '.atlas__tours', '.theme-toggle']) {
      const other = await box(selector)
      const apart = button.x >= other.x + other.width || other.x >= button.x + button.width
        || button.y >= other.y + other.height || other.y >= button.y + button.height
      expect(apart, selector).toBe(true)
    }
    const [trail, search] = [await box('.atlas__trail'), await box('.search-button')]
    expect(trail.x + trail.width).toBeLessThanOrEqual(search.x)
    await page.locator('.build-button').click()
    await expect(page.locator('.builder')).toBeVisible()
  })
}

for (const [width, height] of [[360, 640], [390, 844], [844, 390], [667, 375]]) {
  test.describe(`on a phone of ${width} by ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true })

    test('a tour is made and read by touch, with nothing over anything', async ({ page }) => {
      test.setTimeout(90_000)
      await opened(page, '/world/philosophy?year=-380')
      await expectPressable(page.locator('.build-button'))
      for (const control of ['.search-button', '.layers__toggle', '.atlas__tours', '.theme-toggle', '.atlas__home']) {
        await expectPressable(page.locator(control))
      }
      await page.locator('.build-button').tap()
      await page.locator('.search-button').tap()
      await page.locator('.search__input').fill('plato')
      await page.locator('.search__option').first().tap()
      await expect(page.locator('#builder-here')).toContainText('Plato')
      // One card at a time.
      await expect(page.locator('.panel')).toBeHidden()
      await expectPressable(addStop(page))
      await addStop(page).tap()
      await page.waitForTimeout(600)
      await addStop(page).tap()
      await expect(rows(page)).toHaveCount(2)
      for (const control of await page.locator('.builder__close, .builder__open, .builder__move, .builder__button').all()) {
        await expectPressable(control)
      }
      const [card, dock] = [(await page.locator('.builder').boundingBox())!, (await page.locator('.timeline').boundingBox())!]
      expect(card.y + card.height).toBeLessThanOrEqual(dock.y)

      await page.locator('.builder__open').first().tap()
      const story = page.getByRole('textbox', { name: 'Story' })
      expect(await story.evaluate((field) => Number.parseFloat(getComputedStyle(field).fontSize))).toBeGreaterThanOrEqual(16)
      await story.fill('A garden outside the walls.')
      await expectPressable(page.locator('.builder__back'))
      await page.locator('.builder__back').tap()
      await expectPressable(page.locator('.timeline__play'))

      await page.getByRole('link', { name: 'Preview' }).tap()
      await expect(page).toHaveURL(/shared#/)
      await up(page)
      const label = page.locator('.tour__author')
      await expect(label).toBeInViewport({ ratio: 1 })
      await expect(page.locator('.tour__narration')).toBeInViewport()
      await expectPressable(page.getByRole('button', { name: 'Next stop' }))
      await page.getByRole('button', { name: 'Next stop' }).tap()
      await expect(label).toBeInViewport({ ratio: 1 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    })
  })
}

test('nothing offers another atlas while a tour is being written', async ({ page }) => {
  await opened(page, '/world/philosophy?year=-380&entity=plato#build')
  await addStop(page).click()
  const zoomIn = () => page.evaluate(() => {
    (window as unknown as { __map: { jumpTo(o: object): void } }).__map.jumpTo({ center: [12, 45], zoom: 3.6 })
  })
  await zoomIn()
  await expect(page.locator('.invite')).toHaveCount(0)
  await page.getByRole('button', { name: 'Close your tour' }).click()
  await expect(page.locator('.invite')).not.toHaveCount(0)
})
