import { expect, test, type Page } from '@playwright/test'

/**
 * A month from now at noon, so the date is always one the build has reached
 * and there are always days behind it, whenever this runs.
 */
const NOW = new Date(new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) + 'T12:00:00Z')
const dayBefore = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString().slice(0, 10)

interface Answer { name: string; slug: string; lng: number; lat: number; start: number; end: number; moment: number }

/** Opens a day and hands back its answer, which the page has just been sent. */
async function open(page: Page, path = '/daily'): Promise<Answer> {
  await page.clock.setFixedTime(NOW)
  const file = page.waitForResponse((response) => response.url().includes('/daily/figure/'))
  await page.goto(path)
  const { answer } = await (await file).json()
  await mapReady(page)
  return answer
}

/** The map answers questions only once its style is in. */
async function mapReady(page: Page) {
  await page.waitForFunction(() => {
    const map = (window as unknown as { __map?: { isStyleLoaded(): boolean } }).__map
    return map?.isStyleLoaded()
  }, undefined, { timeout: 30_000 })
}

/** A real click on the map at a place, wherever that is on screen. */
async function pinAt(page: Page, lng: number, lat: number) {
  const at = await page.evaluate(([x, y]) => {
    const map = (window as unknown as { __map: {
      jumpTo(to: object): void
      project(at: [number, number]): { x: number; y: number }
    } }).__map
    map.jumpTo({ center: [x, y] })
    return map.project([x, y])
  }, [lng, lat])
  await page.locator('.maplibregl-canvas').click({ position: at })
  await expect(page.locator('.daily-pin')).toHaveCount(1)
}

async function setYear(page: Page, year: number) {
  await page.locator('button.timeline__year').click()
  await page.getByTestId('year-input').fill(String(year))
  await page.keyboard.press('Enter')
}

const guess = (page: Page) => page.locator('.daily__guess')

/** Far from any figure, and before all of them. */
const NOWHERE = { lng: -140, lat: -45 }

async function guessWrong(page: Page, answer: Answer) {
  // The pin stays where the last guess left it, and is in the way of a second click there.
  if (await page.locator('.daily-pin').count() === 0) await pinAt(page, NOWHERE.lng, NOWHERE.lat)
  // Whichever end of the timeline they are not near.
  await setYear(page, answer.start > 0 ? -700 : 2000)
  await guess(page).click()
}

async function guessRight(page: Page, answer: Answer) {
  await pinAt(page, answer.lng, answer.lat)
  await setYear(page, answer.moment)
  await guess(page).click()
}

test('a guess needs a pin and a year, and neither is filled in for the reader', async ({ page }) => {
  const answer = await open(page)
  await expect(guess(page)).toBeDisabled()
  await expect(guess(page)).toHaveText('Place a pin and set a year')
  await pinAt(page, answer.lng, answer.lat)
  await expect(guess(page)).toHaveText('Set a year to guess')
  await setYear(page, -500)
  await expect(guess(page)).toHaveText('Guess 500 BCE, here')
  await expect(guess(page)).toBeEnabled()
})

test('a wrong guess says which way to look and gives another clue', async ({ page }) => {
  const answer = await open(page)
  await guessWrong(page, answer)

  const feedback = page.locator('.daily__feedback')
  await expect(feedback).toContainText(/Look (north|south|east|west)/)
  await expect(feedback).toContainText(answer.start > 0 ? 'Too early' : 'Too late')
  await expect(feedback).toContainText('New clue')
  await expect(feedback).toContainText('4 guesses left')
  await expect(page.locator('.daily-mark[data-arrow="true"]')).toHaveCount(1)
  // The half of the track that is now ruled out.
  await expect(page.locator('.daily-year__out')).toHaveCount(1)
})

test('nothing on the page names the figure before the end', async ({ page }) => {
  // Three puzzles and twelve guesses, which a busy machine does not do in 30 seconds.
  test.setTimeout(90_000)
  for (const back of [1, 2, 3]) {
    const answer = await open(page, `/daily?day=${dayBefore(back)}`)
    for (let i = 0; i < 4; i++) {
      await guessWrong(page, answer)
      await expect(page.locator('.daily__left')).toContainText(i === 3 ? 'One guess' : `${4 - i} guesses`)
    }
    // Text, alt text, labels, addresses: everything but the scripts.
    const html = await page.locator('.daily').evaluate((el) => {
      const copy = el.cloneNode(true) as HTMLElement
      copy.querySelectorAll('script').forEach((script) => script.remove())
      return copy.outerHTML
    })
    expect(html).not.toContain(answer.name)
    expect(html).not.toContain(`${answer.slug}.`)
    await expect(page.locator('.daily__picture img')).toHaveAttribute('src', /^blob:/)
    await expect(page).toHaveTitle(/^Daily puzzle/)
  }
})

test('finding them opens the atlas in that year with them on it', async ({ page }) => {
  const answer = await open(page)
  await guessWrong(page, answer)
  await guessRight(page, answer)

  const name = page.locator('.daily__name')
  await expect(name).toContainText(answer.name)
  await expect(name).toBeFocused()
  await expect(page.locator('.daily__result')).toHaveText('Found in 2 of 5')
  await expect(page.locator('.daily-truth')).toHaveCount(1)
  // Attribution licences need the author and a link once the picture is named.
  await expect(page.locator('.entity__credit a').first()).toHaveAttribute('href', /^https:/)

  await page.locator('.daily__open a').click()
  await expect(page).toHaveURL(new RegExp(`year=${answer.moment}&entity=${answer.slug}$`))
  await expect(page.locator('.panel')).toContainText(answer.name, { timeout: 30_000 })
})

test('half an answer is kept while the other half is found', async ({ page }) => {
  const answer = await open(page)
  await pinAt(page, NOWHERE.lng, NOWHERE.lat)
  await setYear(page, answer.moment)
  await guess(page).click()

  await expect(page.locator('.daily__feedback')).toContainText('The time is right.')
  await expect(page.getByRole('slider', { name: 'Year' })).toBeDisabled()
  await pinAt(page, answer.lng, answer.lat)
  await guess(page).click()
  await expect(page.locator('.daily__result')).toHaveText('Found in 2 of 5')
})

test('five misses end it gently, with the answer', async ({ page }) => {
  const answer = await open(page)
  for (let i = 0; i < 5; i++) await guessWrong(page, answer)
  await expect(page.locator('.daily__name')).toContainText(answer.name)
  await expect(page.locator('.daily__result')).toHaveText('Not found this time')
  await expect(page.locator('.daily__round')).toHaveCount(5)
})

test('it can be played from the keyboard alone', async ({ page }) => {
  await open(page)
  await page.locator('.maplibregl-canvas').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.daily-pin')).toHaveCount(1)
  const readout = page.locator('.daily__pin-readout')
  const before = await readout.textContent()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(readout).not.toHaveText(before!)

  const slider = page.getByRole('slider', { name: 'Year' })
  await slider.focus()
  await page.keyboard.press('PageDown')
  await page.keyboard.press('ArrowLeft')
  await expect(slider).toHaveAttribute('aria-valuetext', /^1925 CE/)
  await guess(page).focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.daily__feedback')).toContainText('guesses left')
})

test('a game is still there after a reload, and a broken store is only a fresh start', async ({ page }) => {
  const answer = await open(page)
  await guessWrong(page, answer)
  await expect(page.locator('.daily__left')).toHaveText('4 guesses left.')
  await page.reload()
  await expect(page.locator('.daily__left')).toHaveText('4 guesses left.')

  await page.evaluate(() => localStorage.setItem('chronotope:daily:1', '{"2027-01-01":'))
  await page.reload()
  await expect(guess(page)).toHaveText('Place a pin and set a year')
})

test('past days open by address and anything else opens today', async ({ page }) => {
  // Five loads of the whole map, which is most of a test's time on a busy machine.
  test.slow()
  const heading = page.locator('.daily__number time')
  await open(page, `/daily?day=${dayBefore(5)}`)
  await expect(heading).toHaveAttribute('datetime', dayBefore(5))
  for (const bad of [dayBefore(-1), '2020-01-01', '2027-02-30', '%3Cscript%3E']) {
    await open(page, `/daily?day=${bad}`)
    await expect(heading).toHaveAttribute('datetime', dayBefore(0))
  }
  await page.locator('.daily__days a').first().click()
  await expect(heading).toHaveAttribute('datetime', dayBefore(1))
})

test('midnight offers the new figure without taking the old one away', async ({ page }) => {
  await open(page)
  const heading = page.locator('.daily__number time')
  await page.clock.setFixedTime(new Date(NOW.getTime() + 86_400_000))
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.locator('.daily__rollover')).toBeVisible()
  await expect(heading).toHaveAttribute('datetime', dayBefore(0))
  await page.getByRole('button', { name: 'Play today’s' }).click()
  await expect(heading).toHaveAttribute('datetime', dayBefore(-1))
})

test('a clock years behind still gets a puzzle', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2001-01-01T00:00:00Z'))
  await page.goto('/daily')
  await expect(page.locator('.daily__number')).toContainText(/No\. \d+/)
})

test('the result is copied as text that gives nothing away', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const answer = await open(page)
  await guessRight(page, answer)
  await page.getByRole('button', { name: 'Share result' }).click()
  await expect(page.locator('.daily__share')).toContainText('Copied')
  const text = await page.evaluate(() => navigator.clipboard.readText())
  expect(text).toMatch(/^Chronotope daily no\. \d+\nFound in 1 of 5\nWhere ●\nWhen ●\nhttps?:\/\/\S+\/daily\?day=\d{4}-\d\d-\d\d$/)
  expect(text).not.toContain(answer.name)
})

test('it fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const answer = await open(page)

  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  expect(await fits()).toBe(true)
  for (const control of [guess(page), page.getByRole('slider', { name: 'Year' })]) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
  // The picture, the map and the year on one screen: nothing to scroll between.
  const slider = (await page.getByRole('slider', { name: 'Year' }).boundingBox())!
  expect(slider.y + slider.height).toBeLessThanOrEqual(844)

  await guessRight(page, answer)
  await expect(page.locator('.daily__name')).toBeInViewport()
  expect(await fits()).toBe(true)
})
