import { expect, test } from '@playwright/test'
import { filterGrid } from './filter-grid'
test('the inventory stacks both original galleries and keeps header controls apart', async ({
  page,
  isMobile
}, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/skeleton-contract-test?editor=device-inventory')
  const managed = page.getByRole('region', { name: 'Virtual devices', exact: true })
  const external = page.getByRole('region', { name: 'External devices', exact: true })
  const app = managed.locator('[data-app-tile]').first()
  const frame = external.locator('[data-external-device] a > div').first()
  const filter = page.getByRole('button', { name: 'Filter & sort' })
  const add = page.getByRole('main').getByRole('link', { name: 'Add device', exact: true })
  const heading = page.getByRole('heading', { name: 'Devices', exact: true, level: 1 })
  const count = page.locator('header').filter({ has: heading }).getByRole('status')
  await expect(count).toBeVisible()
  const headingBox = (await heading.boundingBox())!
  const countBox = (await count.boundingBox())!
  const countGap = countBox.y - headingBox.y - headingBox.height
  if (await page.evaluate(() => matchMedia('(width < 40rem)').matches)) {
    expect(headingBox.width).toBeLessThanOrEqual(1)
    await expect(page.getByRole('navigation', { name: 'breadcrumb' }).locator('[aria-current="page"]')).toHaveText(
      'Devices'
    )
    await expect(count).toBeInViewport()
  } else {
    expect(countBox.x).toBeCloseTo(headingBox.x)
    expect(countGap).toBeGreaterThanOrEqual(0)
    expect(countGap).toBeLessThanOrEqual(8)
  }
  await expect(app).toBeVisible()
  await expect(frame).toBeVisible()
  const appBox = (await app.boundingBox())!
  const frameBox = (await frame.boundingBox())!
  expect((await managed.boundingBox())!.y).toBeLessThan((await external.boundingBox())!.y)
  expect(appBox.width).toBeLessThan(155)
  await expect(app).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  const arrangement = await app
    .getByRole('link')
    .first()
    .evaluate(link => {
      const icon = link.querySelector('.aspect-square')!.getBoundingClientRect()
      const label = link.querySelector('[title]')!.getBoundingClientRect()
      const status = link.querySelector('span.capitalize[title]')!.getBoundingClientRect()
      return {
        gap: label.top - icon.bottom,
        statusOffset: Math.abs(status.left + status.width / 2 - icon.left - icon.width / 2),
        alignment: Math.abs(label.left + label.width / 2 - icon.left - icon.width / 2)
      }
    })
  expect(arrangement.gap).toBeGreaterThan(0)
  expect(arrangement.alignment).toBeLessThan(1)
  expect(arrangement.statusOffset).toBeLessThan(1)
  if (!isMobile) {
    expect(frameBox.width).toBeGreaterThan(140)
    expect(frameBox.width).toBeLessThan(156)
    expect(frameBox.height).toBeGreaterThan(304)
    expect(frameBox.height).toBeLessThan(331)
  } else expect(frameBox.height).toBeLessThanOrEqual(241)
  await expect(managed.getByRole('button', { name: 'Start', exact: true })).toHaveCount(0)
  const select = managed.getByRole('button', { name: 'Select virtual devices' })
  await expect(select).toBeEnabled()
  await select.click()
  const bar = managed.getByRole('group', { name: 'Selection actions' })
  const actions = bar.getByRole('button', { name: 'Actions', exact: true })
  await actions.press('Enter')
  const menu = page.getByRole('menu', { name: 'Managed device actions' })
  await expect(menu.getByRole('menuitem', { name: 'Stop 0 items' })).toBeDisabled()
  await expect(menu.getByRole('menuitem', { name: 'Delete 0 items' })).toBeDisabled()
  await menu.getByRole('menuitem', { name: 'Select all' }).click()
  await expect(actions).toBeFocused()
  await expect(app.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  await expect(app).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(bar).not.toContainText('0 selected')
  expect((await bar.boundingBox())!.width).toBeLessThan(400)
  expect((await app.boundingBox())!.y).toBe(appBox.y)
  await page.screenshot({ path: testInfo.outputPath('inventory-selection.png') })
  await bar.getByRole('button', { name: 'Done' }).click()
  const refreshControl = page.getByRole('button', { name: 'Refresh devices' })
  const crumb = page.getByRole('navigation', { name: 'breadcrumb' }).locator('[aria-current=page]')
  const controls = await Promise.all([crumb, add, filter, refreshControl].map(control => control.elementHandle()))
  const checkHeader = async () => {
    const [breadcrumbs, header, filters, refresh] = await page.evaluate(
      nodes =>
        nodes.map(node => {
          const { x, y, width, height } = node.getBoundingClientRect()
          return { x, y, width, height }
        }),
      controls
    )
    const bounds = [breadcrumbs, filters, refresh, header]
    for (const [index, first] of bounds.entries()) {
      for (const second of bounds.slice(index + 1)) {
        const intersectX = Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x)
        const intersectY = Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y)
        expect(Math.min(intersectX, intersectY)).toBeLessThanOrEqual(1)
      }
    }
    if (!isMobile) {
      const rowCenter = breadcrumbs.y + breadcrumbs.height / 2
      for (const tool of [filters, refresh]) {
        expect(Math.abs(tool.y + tool.height / 2 - rowCenter)).toBeLessThan(2)
        expect(tool.y + tool.height).toBeLessThanOrEqual(header.y)
      }
    }
    return { breadcrumbs, header, filters, refresh }
  }
  const closed = await checkHeader()
  await filter.focus()
  const focused = await checkHeader()
  await testInfo.attach('inventory-layout.json', {
    body: JSON.stringify({ closed, focused, appBox, frameBox }),
    contentType: 'application/json'
  })
  await page.screenshot({ path: testInfo.outputPath('inventory.png'), fullPage: true })
  await filterGrid(page, 'stocktake')
  await expect(managed.getByText('APK · Stocktake')).toBeVisible()
  await expect(external).toHaveCount(0)
  await filterGrid(page, 'Lab phone')
  await expect(managed).toHaveCount(0)
  await expect(external.getByRole('link', { name: 'Reconnect — Lab phone', exact: true })).toBeVisible()
  await filterGrid(page, '')
  await filter.click()
  const sheet = page.getByRole('dialog', { name: 'Filter and sort devices' })
  await sheet.getByRole('radio', { name: 'Recently opened' }).click()
  await sheet.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(managed.locator('[data-app-tile]').first()).toHaveAttribute('data-app-tile', 'gallery-app-1')
  await expect(external.locator('[data-external-device]').first()).toHaveAttribute(
    'data-external-device',
    /000000000002$/
  )
})

test('uses the illustrated first-use, no-results and source failure states', async ({ page }, testInfo) => {
  await page.goto('/skeleton-contract-test?editor=device-inventory-empty')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { name: 'No devices yet' })).toBeVisible()
  await expect(main.getByRole('link', { name: 'Add device' })).toHaveCount(1)
  await expect(main.locator('header').getByRole('link', { name: 'Add device' })).toBeVisible()
  await expect(main.getByRole('searchbox')).toHaveCount(0)
  await expect(main.getByText('0 devices')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('empty.png') })
  await page.goto('/skeleton-contract-test?editor=device-inventory&q=no-such-device')
  await expect(main.getByRole('heading', { name: 'No matching devices' })).toBeVisible()
  await expect(main.getByRole('group', { name: 'Active filters' })).toContainText('no-such-device')
  await page.screenshot({ path: testInfo.outputPath('filtered-empty.png') })
  await main.getByRole('button', { name: 'Clear search and filters' }).click()
  await expect(main.getByRole('region', { name: 'Virtual devices' })).toBeVisible()
  await page.goto('/skeleton-contract-test?editor=device-inventory-empty-partial')
  await expect(main.getByText('External devices could not be loaded')).toBeVisible()
  await expect(main.getByRole('button', { name: 'Retry' })).toBeVisible()
  await expect(main.getByRole('heading', { name: 'No devices yet' })).toHaveCount(0)
})

test('device captions keep long names accessible on one line', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=device-inventory')
  const caption = page
    .getByRole('region', { name: 'External devices', exact: true })
    .getByRole('link', { name: 'Review phone for the evening warehouse shift', exact: true })
  await expect(caption).toHaveAttribute('title', 'Review phone for the evening warehouse shift')
  const measured = await caption.evaluate(node => {
    return {
      clipped: node.scrollWidth > node.clientWidth,
      height: node.getBoundingClientRect().height,
      lineHeight: parseFloat(getComputedStyle(node).lineHeight),
      ellipsis: getComputedStyle(node).textOverflow
    }
  })
  expect(measured.clipped).toBe(true)
  expect(measured.height).toBeCloseTo(measured.lineHeight)
  expect(measured.ellipsis).toBe('ellipsis')
})

test('inventory loading follows the breadcrumb, tile and phone layout', async ({ page, isMobile }) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=device-inventory-loading')
  const header = page.locator('header').filter({ has: page.getByRole('heading', { name: 'Devices', level: 1 }) })
  const heading = header.getByRole('heading', { name: 'Devices', level: 1 })
  const crumb = header.getByRole('navigation', { name: 'breadcrumb' })
  const gap = async () => {
    const nav = (await crumb.boundingBox())!
    return (await heading.boundingBox())!.y - nav.y - nav.height
  }
  const loadingGap = await gap()
  const titleY = (await heading.boundingBox())!.y
  await expect(page.getByRole('button', { name: 'Filter & sort' })).toBeDisabled()
  const managed = page.getByRole('region', { name: 'Virtual devices', exact: true })
  const external = page.getByRole('region', { name: 'External devices', exact: true })
  const firstTile = managed.locator('ul > li').first()
  const tile = (await firstTile.boundingBox())!
  const phone = (await external.locator('ul > li > div > div').first().boundingBox())!
  await page.goto('/skeleton-contract-test?editor=device-inventory')
  await expect(heading).toBeVisible()
  expect((await heading.boundingBox())!.y).toBe(titleY)
  expect(await gap()).toBe(loadingGap)
  expect((await firstTile.boundingBox())!.width).toBeCloseTo(tile.width)
  expect((await firstTile.boundingBox())!.height).toBeCloseTo(tile.height)
  const actual = (await external.locator('[data-external-device] a > div').first().boundingBox())!
  expect(actual.width).toBeCloseTo(phone.width)
  expect(actual.height).toBeCloseTo(phone.height)
  if (!isMobile) {
    await page.goto('/skeleton-contract-test?editor=workflows')
    const nav = (await page.getByRole('navigation', { name: 'breadcrumb' }).boundingBox())!
    const workflows = (await page.getByRole('heading', { name: 'Workflows', level: 1 }).boundingBox())!
    expect(workflows.y - nav.y - nav.height).toBeCloseTo(loadingGap)
  }
  await page.goto('/skeleton-contract-test?editor=device-inventory-loading&view=list&source=external')
  await expect(managed).toHaveCount(0)
  await expect(external).toBeVisible()
  await expect(external.locator('ul')).toHaveCount(0)
})

test('small galleries show three icons per row with an unobscured checkmark', async ({ page }) => {
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/skeleton-contract-test?editor=device-inventory')
    const gallery = page.getByRole('region', { name: 'Virtual devices', exact: true })
    const grid = gallery.getByRole('list')
    expect(await grid.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(' ').length)).toBe(3)
    await gallery.getByRole('button', { name: 'Select virtual devices' }).click()
    const tile = gallery.getByRole('button', { name: 'Select Checkout terminal', exact: true })
    await tile.click()
    await expect(tile).toHaveAttribute('aria-pressed', 'true')
    await expect(tile.getByText('Error', { exact: true })).toBeVisible()
    const overlap = await tile.evaluate(node => {
      const icon = node.querySelector('.aspect-square')!.getBoundingClientRect()
      const badge = node.querySelector('.tabler-icon-check')!.parentElement!.getBoundingClientRect()
      return Math.min(
        icon.right - badge.left,
        badge.right - icon.left,
        icon.bottom - badge.top,
        badge.bottom - icon.top
      )
    })
    expect(overlap).toBeLessThanOrEqual(0)
  }
})
