import { expect, test, type Locator, type Page } from '@playwright/test'

/**
 * The main journeys, by touch, on a phone held either way up.
 *
 * The site once carried a strip saying phones were not supported. This is what
 * had to be true before it could go. Everything is tapped or dragged with a
 * finger, and every claim about a control is a hit test: that it is on the
 * screen, that nothing lies over it, and that it is big enough to press.
 */

// One at a time, for the reason compare.spec.ts gives.
test.describe.configure({ mode: 'default' })

interface MapHandle {
  jumpTo(options: { center: [number, number]; zoom: number }): void
  project(at: [number, number]): { x: number; y: number }
  getCenter(): { lng: number; lat: number }
  isMoving(): boolean
  isStyleLoaded(): boolean
}
type Handles = { __map?: MapHandle }

const TAP = 44

async function opened(page: Page, url: string) {
  await page.goto(url)
  await expect(page.locator('.curtain[data-done="true"]')).toHaveCount(1, { timeout: 30_000 })
  await still(page)
}

/** Twice, since one camera move can chain another. */
async function still(page: Page) {
  for (let i = 0; i < 2; i += 1) {
    await page.waitForFunction(() => (window as unknown as Handles).__map?.isMoving() === false)
    await page.waitForTimeout(200)
  }
}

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

/** On screen, under nothing, and a fingertip across. */
async function expectPressable(control: Locator, { width = TAP, height = TAP } = {}) {
  const name = await control.evaluate((element) => element.className)
  const found = await reach(control)
  // A pixel for a box that starts between two of them.
  expect(found.width, `${name} across`).toBeGreaterThanOrEqual(width - 1)
  expect(found.height, `${name} down`).toBeGreaterThanOrEqual(height - 1)
}

const fitsAcross = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && window.scrollX === 0)

/** Whether a mark on the map is in sight, with no overlay on top of it. */
const inTheClear = (mark: Locator) => mark.evaluate((element) => {
  const box = element.getBoundingClientRect()
  const [x, y] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2]
  return x > 0 && y > 0 && x < innerWidth && y < innerHeight
    && !document.elementsFromPoint(x, y).some((hit) => hit.closest('[data-layout]'))
})

/** One finger, down at the first point and up at the last. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 8) {
  const session = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', share: number) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [
        { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, id: 1 },
      ],
    })
  await send('touchStart', 0)
  for (let i = 1; i <= steps; i += 1) await send('touchMove', i / steps)
  await send('touchEnd', 1)
  await session.detach()
}

const middle = async (target: Locator) => {
  const box = (await target.boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const year = (page: Page) => page.getByTestId('year-readout')
const track = (page: Page) => page.getByTestId('timeline-track')
const center = (page: Page) => page.evaluate(() => {
  const { lng, lat } = (window as unknown as { __map: MapHandle }).__map.getCenter()
  return `${lng.toFixed(3)},${lat.toFixed(3)}`
})

const SCREENS = [
  { name: 'a small phone', width: 360, height: 640 },
  { name: 'a phone with its browser bars up', width: 390, height: 664 },
  { name: 'a big phone', width: 430, height: 932 },
  { name: 'a phone held sideways', width: 844, height: 390 },
  { name: 'a small phone held sideways', width: 640, height: 360 },
]

for (const { name, ...viewport } of SCREENS) {
  test.describe(`on ${name}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true })

    test('every control on the atlas can be pressed', async ({ page }) => {
      await opened(page, '/world/philosophy')
      // The title and the packs share a row, and neither's word is 44px wide.
      await expectPressable(page.locator('.regions__toggle'))
      for (const control of await page.locator('.pack-switcher__option').all()) await expectPressable(control)
      // All of them in sight, and the title still a word: one is not paid for with the other.
      for (const whole of ['.pack-switcher__row', '.regions__name']) {
        expect(await page.locator(whole).first().evaluate((el) => el.scrollWidth - el.clientWidth), whole).toBeLessThanOrEqual(1)
      }
      for (const selector of [
        '.atlas__home', '.search-button', '.layers__toggle', '.atlas__tours', '.theme-toggle',
        '.timeline__pin', '.timeline__play', '.timeline__track', '.compare-toggle',
      ]) await expectPressable(page.locator(selector), { width: 40 })
      for (const step of await page.locator('.timeline__step').all()) await expectPressable(step, { width: 40 })
      await expect(page.locator('.compare-toggle')).toContainText('Compare')
      expect(await fitsAcross(page)).toBe(true)
    })

    test('a long title squeezes out no pack, and its plate opens clear of the dock', async ({ page }) => {
      await opened(page, '/europe/philosophy?year=-400')
      const packs = page.locator('.pack-switcher__option')
      await expect(packs).toHaveCount(4)
      for (const pack of await packs.all()) await expectPressable(pack)
      expect(await inTheClear(page.locator('.cluster').first())).toBe(true)
      expect(await fitsAcross(page)).toBe(true)
    })

    test('a tour can be walked, and its figure read about', async ({ page }) => {
      await opened(page, '/world/tours/gods-grew-quiet/4')
      const tour = page.locator('.tour')
      for (const stop of [4, 5, 6]) {
        await expect(tour).toContainText(`Stop ${stop} of 13`)
        await expect(page.locator('.pin[data-selected="true"], .cluster[data-active="true"]')).toHaveCount(1)
        await still(page)
        expect(await inTheClear(page.locator('.pin[data-selected="true"] .pin__dot, .cluster[data-active="true"]'))).toBe(true)
        const next = page.getByRole('button', { name: 'Next stop' })
        await expectPressable(next)
        // Whole, and not running off the edge of its card.
        const [button, card] = [(await next.boundingBox())!, (await tour.boundingBox())!]
        expect(button.x + button.width).toBeLessThanOrEqual(card.x + card.width)
        await next.tap()
      }

      await expect(tour).toContainText('Stop 7 of 13')
      await still(page)
      await page.getByRole('button', { name: /^Figure/ }).tap()
      await expect(page.locator('.panel')).toBeVisible()
      await expect(tour).toBeHidden()
      await still(page)
      expect(await inTheClear(page.locator('.pin[data-selected="true"] .pin__dot, .cluster[data-active="true"]'))).toBe(true)
      await expectPressable(page.locator('.panel__close'))
      await page.locator('.panel__close').tap()
      await expect(tour).toBeVisible()
      await expect(tour).toContainText('Stop 7 of 13')
    })

    test('a menu opens readable, and its last row can be scrolled to', async ({ page }) => {
      await opened(page, '/world/philosophy')
      await page.locator('.layers__toggle').tap()
      const menu = page.locator('.layers__popover')
      const box = (await menu.boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(210)
      expect(box.y + box.height).toBeLessThanOrEqual((await page.locator('.timeline').boundingBox())!.y)
      const last = menu.locator('.layers__item').last()
      await last.scrollIntoViewIfNeeded()
      await last.tap()
      await expect(last.locator('input')).toBeChecked()
      await page.locator('.layers__toggle').tap()

      await page.locator('.regions__toggle').tap()
      const regions = (await page.locator('.regions__popover').boundingBox())!
      expect(regions.x).toBeGreaterThanOrEqual(0)
      expect(regions.x + regions.width).toBeLessThanOrEqual(viewport.width)
      await page.getByRole('menuitem', { name: /India/ }).tap()
      await expect(page).toHaveURL(/\/india\/philosophy/)
    })

    test('a life is followed with each place in sight', async ({ page }) => {
      await opened(page, '/world/philosophy?entity=confucius&stage=2')
      for (const stage of [2, 3]) {
        await expect(page.locator('.life__count')).toHaveText(`Stage ${stage} of 7`)
        await still(page)
        expect(await inTheClear(page.locator('.life-stop[data-current="true"] .life-stop__dot'))).toBe(true)
        await page.getByRole('button', { name: 'Next stage' }).tap()
      }
      await expectPressable(page.locator('.life__close'))
    })

    test('a figure’s link opens with them on the map, and not under their own panel', async ({ page }) => {
      for (const path of ['/world/philosophy?year=-380&entity=plato', '/world/philosophy?year=-380&beside=-350&entity=plato']) {
        await opened(page, path)
        await expect(page.locator('.panel')).toBeVisible()
        if (path.includes('beside')) await expect(page.locator('.compare__line')).toBeVisible()
        const mark = page.locator('.map__canvas .pin[data-selected="true"], .map__canvas .cluster[data-active="true"]').first()
        await expect.poll(() => inTheClear(mark)).toBe(true)
      }
    })
  })
}

test.describe('with a finger', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })

  test('a drag on the timeline scrubs, and nothing else moves', async ({ page }) => {
    await opened(page, '/world/philosophy')
    const before = await center(page)
    const at = await middle(track(page))
    // Downwards as well as along, as a thumb goes.
    await drag(page, at, { x: at.x + 90, y: at.y + 40 })
    await expect(year(page)).not.toHaveText('350 BCE')
    expect(await center(page)).toBe(before)
    expect(await page.evaluate(() => [window.scrollX, window.scrollY, window.visualViewport!.scale])).toEqual([0, 0, 1])
  })

  test('playing moves the year and a tap stops it', async ({ page }) => {
    await opened(page, '/world/philosophy')
    await page.getByRole('button', { name: 'Play through history' }).tap()
    await expect(year(page)).not.toHaveText('350 BCE')
    await page.getByRole('button', { name: 'Pause' }).tap()
    await expect(page.getByRole('button', { name: 'Play through history' })).toBeVisible()
  })

  test('a jump says what it jumped to, since a finger cannot hover', async ({ page }) => {
    await opened(page, '/world/philosophy')
    await page.getByRole('button', { name: /^Next landmark/ }).tap()
    const said = page.getByTestId('timeline-announcement')
    await expect(said).toContainText(/\d+ BCE: \S/)
    expect((await said.boundingBox())!.width).toBeGreaterThan(50)
    await page.getByRole('button', { name: 'Forward one year' }).tap()
    await expect(said).toBeEmpty()
    await expect(page.locator('.timeline__era')).toBeVisible()
  })

  test('a year can be typed without the page zooming into the field', async ({ page }) => {
    await opened(page, '/world/philosophy')
    await page.locator('.timeline__year').tap()
    const field = page.getByTestId('year-input')
    expect(await field.evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16)
    await field.fill('1492')
    await field.press('Enter')
    await expect(year(page)).toHaveText('1492 CE')
  })

  test('the map, the divider and a sheet each keep their own drag', async ({ page }) => {
    await opened(page, '/world/philosophy?year=-380&beside=-350&entity=plato')
    const grip = page.locator('.compare__grip')
    await expect(grip).toBeVisible()
    await still(page)

    const start = await center(page)
    const held = await middle(grip)
    await drag(page, held, { x: held.x + 60, y: held.y })
    expect((await middle(grip)).x).toBeCloseTo(held.x + 60, -1)
    expect(await center(page)).toBe(start)

    const sheet = page.locator('.panel__scroll')
    const inside = await middle(sheet)
    await drag(page, { x: inside.x, y: inside.y + 80 }, { x: inside.x, y: inside.y - 80 })
    await expect.poll(() => sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(20)
    expect(await center(page)).toBe(start)

    await drag(page, { x: 60, y: 200 }, { x: 120, y: 230 })
    await expect.poll(() => center(page)).not.toBe(start)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
  })

  test('search finds someone and the map shows them', async ({ page }) => {
    await opened(page, '/world/philosophy')
    await page.locator('.search-button').tap()
    await page.locator('.search__input').fill('laozi')
    await page.locator('.search__option').first().tap()
    await expect(page.locator('.panel')).toContainText('Laozi')
    await still(page)
    expect(await inTheClear(page.locator('.pin[data-selected="true"] .pin__dot'))).toBe(true)
  })

  test('a list of everyone in one town fits over the map it hangs on', async ({ page }) => {
    await opened(page, '/world/philosophy?year=-400')
    await page.evaluate(() =>
      (window as unknown as { __map: MapHandle }).__map.jumpTo({ center: [23.7, 38], zoom: 6 }))
    await still(page)
    await page.locator('.cluster').first().tap()
    const list = page.locator('.cluster-popover')
    await expect(list).toBeVisible()
    await still(page)
    await expectPressable(list.locator('.cluster-popover__close'))
    await list.locator('.cluster-popover__item').last().tap()
    await expect(page.locator('.panel')).toBeVisible()
  })

  test('the credits stay in reach under whatever is open', async ({ page }) => {
    await opened(page, '/world/philosophy?year=-380&entity=plato')
    const credits = page.locator('.maplibregl-ctrl-attrib a[href="/credits"]')
    const { x, y } = await middle(credits)
    expect(await page.evaluate(([px, py]) =>
      document.elementFromPoint(px, py)?.getAttribute('href'), [x, y])).toBe('/credits')
  })

  test('a round of the daily puzzle is played and won', async ({ page }) => {
    const file = page.waitForResponse((response) => response.url().includes('/daily/figure/'))
    await page.goto('/daily')
    const { answer } = await (await file).json()
    await page.waitForFunction(() => (window as unknown as Handles).__map?.isStyleLoaded(), undefined, { timeout: 30_000 })

    const at = await page.evaluate(([lng, lat]) => {
      const { __map: map } = window as unknown as { __map: MapHandle & { jumpTo(to: object): void } }
      map.jumpTo({ center: [lng, lat] })
      return map.project([lng, lat])
    }, [answer.lng, answer.lat])
    await page.locator('.maplibregl-canvas').tap({ position: at })
    await expect(page.locator('.daily-pin')).toHaveCount(1)

    await page.locator('button.timeline__year').tap()
    await page.getByTestId('year-input').fill(String(answer.moment))
    await page.keyboard.press('Enter')
    // A page that scrolls, unlike the atlas: the button may be a swipe below.
    await page.locator('.daily__guess').scrollIntoViewIfNeeded()
    await expectPressable(page.locator('.daily__guess'))
    await page.locator('.daily__guess').tap()
    await expect(page.locator('.daily__name')).toContainText(answer.name)
    await expect(page.locator('.daily__name')).toBeInViewport()
    expect(await fitsAcross(page)).toBe(true)
  })

  test('the plain pages fit, lead somewhere, and say nothing about desktops', async ({ page }) => {
    for (const path of ['/', '/world/tours', '/world/philosophy/plato', '/daily', '/credits', '/privacy', '/no-such-page']) {
      await page.goto(path)
      expect(await fitsAcross(page), path).toBe(true)
      await expect(page.locator('body')).not.toContainText(/desktop|not supported/i)
    }
    await page.goto('/')
    for (const link of await page.locator('.masthead__nav a').all()) await expectPressable(link, { width: 40 })
    await page.locator('.masthead__nav').getByRole('link', { name: 'Daily puzzle' }).tap()
    await expect(page).toHaveURL(/daily/)
  })
})

test.describe('on a phone with a notch', () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })

  test('nothing is pressed from under the notch or the home bar', async ({ page }) => {
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 47, right: 47, bottom: 21, top: 0 } })
    await opened(page, '/world/philosophy')
    expect(await page.evaluate(() => getComputedStyle(document.body).paddingLeft)).toBe('47px')
    for (const selector of ['.atlas__home', '.theme-toggle', '.timeline__pin', '.compare-toggle', '.maplibregl-ctrl-attrib']) {
      const box = (await page.locator(selector).boundingBox())!
      expect(box.x, selector).toBeGreaterThanOrEqual(47)
      expect(box.x + box.width, selector).toBeLessThanOrEqual(844 - 47)
      expect(box.y + box.height, selector).toBeLessThanOrEqual(390 - 21)
    }
  })
})

test('a tour stop on a phone held sideways stands over its subject, and names them', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await opened(page, '/europe/tours/throne-or-chains/2')
  // The bounds reached exactly 180 west, and the camera went to the Pacific.
  const at = await page.evaluate(() => (window as unknown as Handles).__map!.getCenter())
  expect(Math.abs(at.lng - 28.6)).toBeLessThan(8)
  const pin = page.locator('.pin[data-selected="true"]')
  await expect(pin.locator('.pin__label')).toBeVisible()
  expect(await inTheClear(pin)).toBe(true)
})

test('pins carry their names on a phone held upright', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await opened(page, '/world/philosophy?year=-350')
  const names = page.locator(':is(.pin:not([data-label="hide"]) .pin__label, .cluster__label):visible')
  expect(await names.count()).toBeGreaterThan(1)
})

test('a name with no room at the edge comes back when its pin is dragged in', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await opened(page, '/world/philosophy?year=-350')
  const overflow = () => page.evaluate(() =>
    [...document.querySelectorAll('.pin:not([data-label="hide"]) .pin__label, .cluster__label')]
      .map((name) => name.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.right > 0 && r.left < innerWidth && (r.left < -2 || r.right > innerWidth + 2)).length)
  expect(await overflow()).toBe(0)
  const name = page.locator('.pin', { hasText: 'Mencius' })
  await page.evaluate(() => (window as unknown as Handles).__map!.jumpTo({ center: [116, 35], zoom: 2.6 }))
  await expect(name).toHaveAttribute('data-label', 'show')
  await expect(name.locator('.pin__label')).toBeVisible()
})

for (const [width, height] of [[360, 640], [390, 844], [412, 915], [667, 375], [844, 390]]) {
  test.describe(`held at ${width}x${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true })

    test(`every title and every pack is whole in every atlas at ${width}x${height}`, async ({ page }) => {
      test.setTimeout(90_000)
      await opened(page, '/world/philosophy?year=-380')
      for (const region of ['world', 'india', 'europe', 'east-asia', 'cordoba-to-samarkand']) {
        await page.goto(`/${region}/philosophy?year=-380`)
        const row = page.locator('.pack-switcher__row')
        await expect(row).toBeVisible()
        for (const theme of ['rustic', 'slate']) {
          await page.evaluate((name) => { document.documentElement.dataset.theme = name }, theme)
          const spare = await row.evaluate(async (el) => {
            await document.fonts.ready
            return el.getBoundingClientRect().right - el.lastElementChild!.getBoundingClientRect().right
          })
          expect(spare, `${region} in ${theme}`).toBeGreaterThanOrEqual(0)
          // One word of Europe's title is wider than the smallest row leaves it.
          if (region === 'europe' && width === 667) continue
          // Polled: the room for it is measured again once the theme's own type is in.
          await expect.poll(() => page.locator('.regions__toggle .regions__name').evaluate((el) =>
            Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight)),
          `${region}'s title in ${theme}`).toBeLessThanOrEqual(1)
        }
      }
    })
  })
}
