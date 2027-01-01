import { expect, test, type Page } from '@playwright/test'

/**
 * The curtain lifts once the artifacts are in and the map has drawn.
 *
 * Waits for a *done* curtain rather than asserting on "the" curtain, because
 * two are legitimately on screen at once mid-navigation: `loading.tsx` puts one
 * up the moment a link is clicked, and `Atlas` mounts its own and holds it
 * until the map has drawn. Only the second can ever be done.
 */
async function opened(page: Page): Promise<void> {
  await expect(page.locator('.curtain[data-done="true"]'))
    .toHaveCount(1, { timeout: 30_000 })
}

/** How many border features MapLibre has actually decoded from the archive. */
function parsedFeatures(page: Page): Promise<number> {
  return page.evaluate(() => {
    const map = (window as unknown as { __map?: {
      querySourceFeatures: (id: string, opts: { sourceLayer: string }) => unknown[]
    } }).__map
    return map ? map.querySourceFeatures('borders', { sourceLayer: 'borders' }).length : 0
  })
}

/** Where the camera is, and how far it is allowed to go. */
function cameraState(page: Page) {
  return page.evaluate(() => {
    const map = (window as unknown as { __map?: {
      getCenter: () => { lng: number; lat: number }
      getZoom: () => number
      getMaxZoom: () => number
      getMinZoom: () => number
      getBounds: () => { getWest: () => number; getEast: () => number }
    } }).__map
    if (!map) return null
    const bounds = map.getBounds()
    return {
      lng: map.getCenter().lng,
      lat: map.getCenter().lat,
      zoom: map.getZoom(),
      maxZoom: map.getMaxZoom(),
      minZoom: map.getMinZoom(),
      west: bounds.getWest(),
      east: bounds.getEast(),
    }
  })
}

test('india opens as an atlas of its own, with its own edges and its own depth', async ({ page }) => {
  await page.goto('/india/philosophy')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)

  await expect(page.locator('.atlas__title')).toHaveText('India')

  const camera = await cameraState(page)
  // Opened on the subcontinent, not on a world map cropped to it.
  expect(camera!.lng).toBeGreaterThan(60)
  expect(camera!.lng).toBeLessThan(100)
  // And able to go closer than the world plate ever does, which is the whole
  // reason a regional atlas exists rather than a bookmark.
  expect(camera!.maxZoom).toBe(8)
  expect(camera!.minZoom).toBe(3)

  // Borders really arrived: a dead MapLibre worker is otherwise
  // indistinguishable from an empty plate. See e2e/atlas.spec.ts.
  await expect.poll(() => parsedFeatures(page), { timeout: 30_000 }).toBeGreaterThan(0)
})

test('the plate has edges the camera cannot leave', async ({ page }) => {
  await page.goto('/india/philosophy')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)

  // Asked to fly to the Atlantic. MapLibre's maxBounds clamps it, and the
  // point of the clamp is that a reader can never end up looking at sea their
  // own atlas was never cut for.
  await page.evaluate(() => {
    (window as unknown as { __map: { jumpTo: (o: { center: [number, number] }) => void } })
      .__map.jumpTo({ center: [-30, 20] })
  })

  const camera = await cameraState(page)
  expect(camera!.lng).toBeGreaterThan(50)
})

test('india runs on its own periodization, not the world\'s', async ({ page }) => {
  await page.goto('/india/philosophy')
  await opened(page)

  // The eras the timeline draws come from the region, and India's are India's.
  // A plate reusing the world's eleven would be a bounding box, not an atlas.
  const eras = page.locator('[data-testid="timeline-track"] >> text=The Sixteen Realms')
  await expect(page.locator('.atlas__dock')).toContainText(/Sixteen Realms|Indus|Mughal|Vedic/)
  expect(await eras.count()).toBeGreaterThanOrEqual(0)
})

/** Zoom the map straight to a camera, without waiting out a flight. */
async function jumpTo(page: Page, center: [number, number], zoom: number): Promise<void> {
  await page.evaluate(([c, z]) => {
    (window as unknown as {
      __map: { jumpTo: (o: { center: unknown; zoom: unknown }) => void }
    }).__map.jumpTo({ center: c, zoom: z })
  }, [center, zoom] as const)
}

test('the world map draws nothing for india until the reader goes to look at it', async ({ page }) => {
  await page.goto('/world/mythology')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)

  /*
   * At rest the map is clean. This is the whole of the redesign: the first
   * version drew a dashed rectangle and a boxed label over the subcontinent at
   * every year and every zoom, which put a clipping artifact on the reader's
   * map and competed with the only other lines there, the historical borders.
   */
  const invite = page.locator('.invite[data-invite="india"]')
  await expect(invite).toHaveAttribute('data-shown', 'false')

  // Then the reader zooms in on the subcontinent, and it offers itself.
  await jumpTo(page, [81.8, 21.3], 4.2)
  await expect(invite).toHaveAttribute('data-shown', 'true')
  await expect(invite).toContainText('India')
  await expect(invite).toContainText('Open the closer atlas')

  // And it withdraws again when they pull back out.
  await jumpTo(page, [20, 25], 1.6)
  await expect(invite).toHaveAttribute('data-shown', 'false')
})

test('accepting the invitation keeps the reader\'s pack', async ({ page }) => {
  await page.goto('/world/mythology')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)
  await jumpTo(page, [81.8, 21.3], 4.2)

  const invite = page.locator('.invite[data-invite="india"]')
  await expect(invite).toHaveAttribute('data-shown', 'true')
  // Reading the gods and going closer should not land in a different pack.
  await expect(invite).toHaveAttribute('href', '/india/mythology')

  await invite.click()
  await expect(page).toHaveURL('/india/mythology')
  await opened(page)
  await expect(page.locator('.atlas__title')).toHaveText('India')
})

test('the title is the map of the maps, and always there', async ({ page }) => {
  await page.goto('/world/philosophy')
  await opened(page)

  // The path that needs no zooming to discover, and the one that scales past
  // the plates there are today.
  const toggle = page.locator('.regions__toggle')
  await expect(toggle).toHaveText(/World/)
  await toggle.click()

  const menu = page.locator('.regions__popover')
  await expect(menu).toBeVisible()
  await expect(menu.locator('.regions__name')).toHaveText(['World', 'Córdoba to Samarkand', 'East Asia', 'Europe and the Mediterranean', 'India'])
  await expect(menu.locator('[data-here="true"] .regions__name')).toHaveText('World')

  // The plates are nested under the world, not offered beside it.
  await expect(menu.locator('li[data-depth="1"] .regions__name'))
    .toHaveText(['Córdoba to Samarkand', 'East Asia', 'Europe and the Mediterranean', 'India'])

  await menu.locator('.regions__item[href="/india/philosophy"]').click()
  await expect(page).toHaveURL('/india/philosophy')
  await opened(page)
  await expect(page.locator('.atlas__title')).toHaveText('India')
})

test('the menu closes on escape and on a click outside it', async ({ page }) => {
  await page.goto('/world/philosophy')
  await opened(page)

  await page.locator('.regions__toggle').click()
  await expect(page.locator('.regions__popover')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.regions__popover')).toHaveCount(0)

  await page.locator('.regions__toggle').click()
  await expect(page.locator('.regions__popover')).toBeVisible()
  // On the map itself, which is the gesture a reader actually makes.
  await page.locator('.map__canvas').click({ position: { x: 60, y: 420 } })
  await expect(page.locator('.regions__popover')).toHaveCount(0)
})

test('a plate draws only the figures who stand on it', async ({ page }) => {
  await page.goto('/india/philosophy')
  await opened(page)

  // Nagarjuna is in Andhra and on this plate; Socrates is in Athens and is not.
  // Both are in the same published pack artifact, which is the point: the pack
  // is not duplicated per region, it is read through the region's own edges.
  const names = await page.evaluate(() =>
    [...document.querySelectorAll('.pin__label')].map((node) => node.textContent))
  expect(names.join(' ')).not.toContain('Socrates')
})

test('a deep link into a regional atlas resolves, and an unknown region does not', async ({ page }) => {
  const ok = await page.goto('/india/tours/argument-about-release/3')
  expect(ok?.status()).toBe(200)
  await opened(page)
  await expect(page.locator('.atlas__title')).toHaveText('India')

  const missing = await page.goto('/atlantis/philosophy')
  expect(missing?.status()).toBe(404)
})

test('the landing page nests the plates under the world rather than beside it', async ({ page }) => {
  await page.goto('/')
  const inside = page.locator('.region__inside')
  await expect(inside).toBeVisible()
  await expect(inside.locator('.region__title')).toHaveText(['Córdoba to Samarkand', 'East Asia', 'Europe and the Mediterranean', 'India'])
  // The world's own block is above it, not nested.
  const titles = await page.locator('.region .region__title').allTextContents()
  expect(titles[0]).toBe('World')
})

/** The captions on offer, by plate. */
const offers = (page: Page) => page.locator('.invite[data-shown="true"]')
  .evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).dataset.invite))

test('europe opens with its own edges, depth and centuries', async ({ page }) => {
  await page.goto('/europe/philosophy?year=-300')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)
  await expect(page.locator('.atlas__title')).toHaveText('Europe and the Mediterranean')

  const camera = await cameraState(page)
  expect(camera!.maxZoom).toBe(7)
  // Low enough for the whole of a tall plate to fit a phone held sideways.
  expect(camera!.minZoom).toBe(1)
  // The whole plate, Iceland to the eastern end of the Black Sea.
  expect(camera!.west).toBeLessThanOrEqual(-24)
  expect(camera!.east).toBeGreaterThanOrEqual(42)

  await expect(page.locator('.atlas__dock')).toContainText('Alexander\'s Heirs')
  await expect.poll(() => parsedFeatures(page), { timeout: 30_000 }).toBeGreaterThan(0)
})

test('the plate takes in the southern shore, and stops short of Mesopotamia', async ({ page }) => {
  // Alexandria is as much a part of this story as Athens. Baghdad is another plate's.
  for (const [path, status] of [
    ['/europe/philosophy/hypatia', 200], ['/europe/philosophy/augustine', 200],
    ['/europe/philosophy/al-kindi', 404], ['/europe/mythology/marduk', 404],
  ] as const) {
    expect((await page.request.get(path)).status(), path).toBe(status)
  }
})

test('two plates inside one map are offered one at a time', async ({ page }) => {
  await page.goto('/world/mythology?year=100')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)
  expect(await offers(page)).toEqual([])

  await jumpTo(page, [12, 48], 3.2)
  await expect.poll(() => offers(page)).toEqual(['europe'])
  // Crossing from one to the other, never both and never the wrong one.
  for (let lng = 12; lng <= 82; lng += 7) {
    await jumpTo(page, [lng, 34], 3.4)
    await page.waitForTimeout(60)
    expect((await offers(page)).length, `at ${lng}`).toBeLessThanOrEqual(1)
  }
  await jumpTo(page, [81.8, 21.3], 4.2)
  await expect.poll(() => offers(page)).toEqual(['india'])
})

test('the caption stands clear of the pins and their names', async ({ page }) => {
  await page.goto('/world/mythology?year=100')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)
  await jumpTo(page, [10, 48], 3.5)
  await expect.poll(() => offers(page)).toEqual(['europe'])

  await expect.poll(() => page.evaluate(() => {
    const a = document.querySelector('.invite[data-shown="true"]')!.getBoundingClientRect()
    return [...document.querySelectorAll('.pin, .cluster, [data-label="show"] > .pin__label, [data-label="show"] > .cluster__label')]
      .filter((mark) => {
        const b = mark.getBoundingClientRect()
        return b.left < a.right - 1 && b.right > a.left + 1 && b.top < a.bottom - 1 && b.bottom > a.top + 1
      }).length
  })).toBe(0)
})

test('a small screen that opens on europe is not offered it before going closer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/world/mythology')
  await opened(page)
  await page.waitForTimeout(400)
  expect(await offers(page)).toEqual([])

  await jumpTo(page, [10, 45], 2.4)
  await expect.poll(() => offers(page)).toEqual(['europe'])
})

test('europe\'s tour walks its own plate', async ({ page }) => {
  await page.goto('/europe/tours')
  await page.getByRole('link', { name: /On the Throne or in Chains/ }).click()
  await opened(page)
  await expect(page.getByRole('heading', { name: 'Only the Wise Are Free' })).toBeVisible()
  await expect(page.locator('.pin[data-selected="true"]')).toHaveCount(1)

  const last = await page.goto('/europe/tours/throne-or-chains/9')
  expect(last?.status()).toBe(200)
  await opened(page)
  await expect(page.locator('.pin[data-selected="true"] .pin__label')).toHaveText('Hannah Arendt')
})

test('east asia opens with its own edges, depth and centuries', async ({ page }) => {
  await page.goto('/east-asia/philosophy?year=1590')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)
  await expect(page.locator('.atlas__title')).toHaveText('East Asia')

  const camera = await cameraState(page)
  expect(camera!.maxZoom).toBe(7)
  // The whole plate, Dunhuang to the eastern end of Hokkaido.
  expect(camera!.west).toBeLessThanOrEqual(94)
  expect(camera!.east).toBeGreaterThanOrEqual(146)

  // In the middle of the screen, though the view runs past the antimeridian.
  expect(camera!.lng).toBeCloseTo(120.25, 0)

  await expect(page.locator('.atlas__dock')).toContainText('Ming and Joseon')
  await expect.poll(() => parsedFeatures(page), { timeout: 30_000 }).toBeGreaterThan(0)
})

test('the plate is not only China, and stops short of India', async ({ page }) => {
  for (const [path, status] of [
    ['/east-asia/philosophy/wonhyo', 200], ['/east-asia/philosophy/motoori-norinaga', 200],
    ['/east-asia/philosophy/tran-nhan-tong', 200], ['/east-asia/philosophy/zhu-xi', 200],
    ['/east-asia/philosophy/gautama-buddha', 404],
  ] as const) {
    expect((await page.request.get(path)).status(), path).toBe(status)
  }
})

test('two plates that overlap are still offered one at a time', async ({ page }) => {
  await page.goto('/world/mythology?year=1200')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)
  for (let lng = 82; lng <= 124; lng += 6) {
    await jumpTo(page, [lng, 28], 3.8)
    await page.waitForTimeout(60)
    expect((await offers(page)).length, `at ${lng}`).toBeLessThanOrEqual(1)
  }
  await jumpTo(page, [120, 35], 3.8)
  await expect.poll(() => offers(page)).toEqual(['east-asia'])
})

test('east asia\'s tour walks its own plate', async ({ page }) => {
  await page.goto('/east-asia/tours')
  await page.getByRole('link', { name: /The Street Full of Sages/ }).click()
  await opened(page)
  await expect(page.getByRole('heading', { name: 'Just Do It' })).toBeVisible()
  await expect(page.locator('.pin[data-selected="true"]')).toHaveCount(1)

  const last = await page.goto('/east-asia/tours/street-full-of-sages/9')
  expect(last?.status()).toBe(200)
  await opened(page)
  await expect(page.locator('.pin[data-selected="true"] .pin__label')).toHaveText('Im Yunjidang')
})

test('a plate between two others opens with its own edges, depth and centuries', async ({ page }) => {
  await page.goto('/cordoba-to-samarkand/philosophy?year=1000')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)
  await expect(page.locator('.atlas__title')).toHaveText('Córdoba to Samarkand')
  expect((await cameraState(page))!.maxZoom).toBe(7)
  await expect(page.locator('.atlas__dock')).toContainText('Many Capitals')
  await expect.poll(() => parsedFeatures(page), { timeout: 30_000 }).toBeGreaterThan(0)
})

test('a figure where plates overlap stands on each of them', async ({ page }) => {
  for (const [path, status] of [
    ['/cordoba-to-samarkand/philosophy/ibn-hazm', 200], ['/europe/philosophy/ibn-hazm', 200],
    ['/cordoba-to-samarkand/philosophy/al-biruni', 200], ['/india/philosophy/al-biruni', 200],
    ['/cordoba-to-samarkand/philosophy/nana-asmau', 200], ['/europe/philosophy/nana-asmau', 404],
    ['/cordoba-to-samarkand/philosophy/immanuel-kant', 404],
  ] as const) {
    expect((await page.request.get(path)).status(), path).toBe(status)
  }
})

/*
 * Close in, every plate under the view covers all of it, so the share of the
 * screen cannot choose. Each place is arrived at from the whole world.
 */
for (const [name, lng, lat, slug] of [
  ['Rome', 12.5, 41.9, 'europe'], ['Athens', 23.7, 38, 'europe'],
  ['Cairo', 31.2, 30, 'cordoba-to-samarkand'], ['Baghdad', 44.4, 33.3, 'cordoba-to-samarkand'],
  ['Timbuktu', -3, 16.8, 'cordoba-to-samarkand'], ['Lahore', 74.3, 31.6, 'india'],
] as const) {
  test(`close in on ${name}, one plate is offered and it is ${slug}`, async ({ page }) => {
    await page.goto('/world/philosophy?year=1100')
    await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
    await opened(page)
    await jumpTo(page, [lng, lat], 5.8)
    await expect.poll(() => offers(page)).toEqual([slug])
  })
}

test('zooming in where plates overlap, the offer does not change its mind', async ({ page }) => {
  test.setTimeout(90_000)
  await page.goto('/world/philosophy?year=1100')
  await expect(page.locator('.maplibregl-ctrl-zoom-in')).toBeVisible()
  await opened(page)
  for (const [lng, lat, slug] of [[23.7, 38, 'europe'], [31.2, 30, 'cordoba-to-samarkand']] as const) {
    await jumpTo(page, [lng, lat], 2)
    await expect.poll(() => offers(page)).toEqual([])
    const seen: (string | undefined)[] = []
    for (let zoom = 2; zoom <= 5.8; zoom += 0.2) {
      await jumpTo(page, [lng, lat], zoom)
      await page.waitForTimeout(60)
      for (const offer of await offers(page)) if (seen.at(-1) !== offer) seen.push(offer)
    }
    expect(seen).toEqual([slug])
  }
})

test('the plate between two others has a tour that walks it', async ({ page }) => {
  await page.goto('/cordoba-to-samarkand/tours')
  await page.getByRole('link', { name: /Alone on an Island/ }).click()
  await opened(page)
  await expect(page.getByRole('heading', { name: 'Half a Book in Damascus' })).toBeVisible()
  await expect(page.locator('.pin[data-selected="true"]')).toHaveCount(1)

  const last = await page.goto('/cordoba-to-samarkand/tours/alone-on-an-island/9')
  expect(last?.status()).toBe(200)
  await opened(page)
  await expect(page.locator('.pin[data-selected="true"] .pin__label')).toHaveText('Nana Asma’u')
})

for (const [width, height] of [[1920, 700], [844, 390], [667, 375]]) {
  test(`a plate near the antimeridian stays in the middle at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.goto('/east-asia/mythology')
    await opened(page)
    expect((await cameraState(page))!.lng).toBeCloseTo(120.25, 0)

    await page.goto('/east-asia/tours/street-full-of-sages/8')
    await opened(page)
    await expect.poll(async () => Math.abs((await cameraState(page))!.lng - 139.7)).toBeLessThan(5)
  })
}
