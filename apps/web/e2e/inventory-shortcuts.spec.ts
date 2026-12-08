import { expect, test } from '@playwright/test'
import { galleryPreviewApplications } from '../src/features/applications/list/apps-gallery-preview-data'
import { actionOk } from '../src/shared/actions/action-result'
import { inventoryLabels } from '../src/shared/model/applications/inventory-labels'

const recentApps = [
  { id: 'recent-2', name: 'Warehouse scanner', openedAt: 200, status: 'stopped' },
  {
    id: 'recent-1',
    name: 'Inventory worker',
    openedAt: 100,
    status: 'error',
    ownerDisplayName: 'Operations',
    canClone: true
  }
]

test('device hover previews show full portrait and landscape screenshots', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/api/bff/devices', route =>
    route.fulfill({
      json: actionOk(
        galleryPreviewApplications.map((app, index) =>
          index === 0 ? { ...app, status: 'running', lifecycleStage: 'ready' } : app
        )
      )
    })
  )
  for (const { width, height } of [
    { width: 600, height: 1200 },
    { width: 1200, height: 600 }
  ]) {
    await page.mouse.move(0, 0)
    await page.goto('/skeleton-contract-test?editor=device-inventory-snapshot')
    const dataUrl = await page.evaluate(
      ({ imageWidth, imageHeight }) => {
        const canvas = document.createElement('canvas')
        canvas.width = imageWidth
        canvas.height = imageHeight
        return canvas.toDataURL()
      },
      { imageWidth: width, imageHeight: height }
    )
    await page.route('**/runtime/snapshot', route =>
      route.fulfill({
        json: { ok: true, requestId: 'preview', data: { dataUrl, capturedAt: '2026-11-14T10:00:00Z' } }
      })
    )
    const trigger = page.getByRole('link', { name: 'Open Inventory worker', exact: true })
    const before = await trigger.boundingBox()
    await trigger.hover()
    const popup = page.locator('[data-slot="app-snapshot-preview"]')
    const image = popup.getByRole('img', { name: /^Latest screenshot/ })
    await expect
      .poll(() =>
        image.evaluate(node => {
          const rect = node.getBoundingClientRect()
          return rect.height > 0 ? rect.width / rect.height : 0
        })
      )
      .toBeCloseTo(width / height, 2)
    expect(await popup.boundingBox()).toEqual(await image.boundingBox())
    await expect(popup.getByText(/Captured/)).toHaveCount(0)
    expect(await trigger.boundingBox()).toEqual(before)
    await page.unroute('**/runtime/snapshot')
  }
})

test('the shortcuts sidebar spans the console and remembers its visibility across pages', async ({ page }) => {
  for (const width of [1024, 1440, 2294]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=apps-shortcuts-saved')
    const panel = page.getByRole('complementary', { name: 'My shortcuts' })
    const inventory = page.getByRole('region', { name: 'Device results', exact: true })
    const run = panel.getByRole('button', { name: /^Run Morning stock check/ })
    await expect(run).toBeVisible()
    for (const height of [640, 1345]) {
      await page.setViewportSize({ width, height })
      const box = (await panel.boundingBox())!
      expect(box.y).toBe(8)
      expect(box.y + box.height).toBe(height - 8)
      expect(box.x + box.width).toBe(width - 8)
      const gallery = (await inventory.boundingBox())!
      expect(gallery.x + gallery.width).toBeLessThan(box.x)
    }
    const before = (await inventory.boundingBox())!
    await panel.getByRole('button', { name: 'Hide shortcuts' }).click()
    await expect(run).toBeHidden()
    await expect.poll(async () => (await inventory.boundingBox())!.width).toBeGreaterThan(before.width)
    await page.goto('/skeleton-contract-test?editor=workflow-shell')
    await panel.getByRole('button', { name: 'Show shortcuts' }).click()
    await expect(run).toBeVisible()
    await page.reload()
    await expect(run).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  }
})

test('phone shortcuts open from navigation and return focus to the same page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/skeleton-contract-test?editor=apps-shortcuts-empty')
  const trigger = page.getByRole('button', { name: 'Shortcuts', exact: true })
  await trigger.click()
  const drawer = page.getByRole('dialog', { name: 'My shortcuts' })
  await page.route('**/api/bff/shortcuts/options?scope=all', route =>
    route.fulfill({ json: actionOk({ workflows: [], targets: [] }) })
  )
  const add = drawer.getByRole('button', { name: 'New shortcut' })
  await add.click()
  await page.getByRole('menuitem', { name: 'Run a workflow' }).click()
  const editor = page.getByRole('dialog', { name: 'New shortcut' })
  await expect(editor).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(editor).toBeHidden()
  await expect(add).toBeFocused()
  await expect(drawer.getByText('Pin an app or device for quick access.')).toBeVisible()
  await page.route('**/api/bff/shortcuts/options?kind=device&scope=all', route =>
    route.fulfill({ json: actionOk([{ kind: 'external', id: 'lab', name: 'Lab phone' }]) })
  )
  await add.click()
  await page.getByRole('menuitem', { name: 'Open an app or device' }).click()
  const bookmark = page.getByRole('dialog', { name: 'New device shortcut' })
  await bookmark.getByRole('combobox').click()
  await page.getByRole('option', { name: 'Lab phone' }).click()
  await expect(bookmark.getByRole('button', { name: 'Save shortcut' })).toBeEnabled()
  await bookmark.getByRole('button', { name: 'Cancel' }).click()
  await expect(add).toBeFocused()
  await drawer.getByRole('button', { name: 'Close shortcuts' }).click()
  await expect(drawer).toBeHidden()
  await expect(trigger).toBeFocused()
  await expect(page.getByRole('region', { name: 'Device results', exact: true })).toBeVisible()
})

test('a phone long press selects shortcuts for a single confirmed removal', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Uses the touch-enabled phone project')
  await page.goto('/skeleton-contract-test?editor=apps-shortcuts-large')
  await page.getByRole('button', { name: 'Shortcuts', exact: true }).tap()
  const drawer = page.getByRole('dialog', { name: 'My shortcuts' })
  const first = drawer.getByRole('button', { name: /^Run Morning stock/ })
  await first.tap({ trial: true })
  const box = (await first.boundingBox())!
  const session = await page.context().newCDPSession(page)
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: box.x + 24, y: box.y + box.height / 2 }]
  })
  await expect(drawer.getByText('1 selected')).toBeVisible()
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(drawer.getByRole('button', { name: /^Select Morning stock/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(drawer.getByRole('button', { name: /^Select Check remaining stock/ })).toHaveAttribute(
    'aria-pressed',
    'false'
  )
  await drawer.getByRole('button', { name: /^Select Check remaining stock/ }).tap()
  await expect(drawer.getByText('2 selected')).toBeVisible()
  await expect(drawer.getByRole('button', { name: 'Edit shortcut' })).toHaveCount(0)
  await drawer.getByRole('button', { name: 'Remove selected shortcuts' }).tap()
  const confirmation = page.getByRole('dialog', { name: 'Remove 2 shortcuts?' })
  await confirmation.getByRole('button', { name: 'Cancel' }).tap()
  await drawer.getByRole('button', { name: 'Clear selection' }).tap()
  await expect(first).toBeVisible()
})

test('shortcut actions appear on hover and keyboard focus', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Uses desktop hover and keyboard navigation')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=apps-shortcuts-saved')
  const panel = page.getByRole('complementary', { name: 'My shortcuts' })
  const add = panel.getByRole('button', { name: 'New shortcut' })
  await add.hover()
  await expect(page.getByText('New shortcut', { exact: true })).toBeVisible()
  expect(await add.getAttribute('title')).toBeNull()
  await page.mouse.move(0, 0)
  await panel.getByRole('button', { name: 'Hide shortcuts' }).focus()
  await page.keyboard.press('Shift+Tab')
  await expect(add).toBeFocused()
  await expect(page.getByText('New shortcut', { exact: true })).toBeVisible()
  const run = panel.getByRole('button', { name: /^Run Morning stock check/ })
  const actions = panel.getByRole('button', { name: 'Actions for Morning stock check' })
  const menu = page.getByRole('menu', { name: 'Actions for Morning stock check' })
  await expect(actions).toHaveCSS('opacity', '0')
  await run.hover()
  await expect(actions).toHaveCSS('opacity', '1')
  await actions.click()
  await expect(menu.getByRole('menuitem')).toHaveText(['Run', 'Edit', 'Select', 'Remove'])
  await page.keyboard.press('Escape')
  await page.mouse.move(0, 0)
  await panel.getByRole('button', { name: 'Hide shortcuts' }).focus()
  await expect(actions).toHaveCSS('opacity', '0')
  await page.keyboard.press('Tab')
  await expect(run).toBeFocused()
  await expect(actions).toHaveCSS('opacity', '1')
  await page.keyboard.press('Tab')
  await expect(actions).toBeFocused()
  await page.keyboard.press('Space')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(actions).toBeFocused()
  await page.keyboard.press('Enter')
  await menu.getByRole('menuitem', { name: 'Remove' }).click()
  const confirmation = page.getByRole('dialog', { name: 'Remove “Morning stock check”?' })
  await confirmation.getByRole('button', { name: 'Cancel' }).click()
  await expect(actions).toBeFocused()
})

test('the last device is reachable beside the desktop shortcut rail', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=apps-shortcuts-large')
  const dock = page.getByRole('complementary', { name: 'My shortcuts' })
  const startingPosition = (await dock.boundingBox())!
  const secondShortcut = dock.getByRole('button', { name: /^Run Check remaining stock/ })
  await expect(secondShortcut).toBeInViewport()
  await expect(dock.getByRole('button', { name: /^Edit / })).toHaveCount(0)
  const add = dock.getByRole('button', { name: 'New shortcut' })
  const title = dock.getByRole('heading', { name: 'My shortcuts' })
  const headingBox = (await title.boundingBox())!
  const addBox = (await add.boundingBox())!
  expect(addBox.y).toBeLessThan(headingBox.y + headingBox.height)
  expect(addBox.y + addBox.height).toBeGreaterThan(headingBox.y)
  await secondShortcut.click({ button: 'right' })
  await expect(page.getByRole('menuitem', { name: 'Edit' })).toBeVisible()
  await page.keyboard.press('Escape')
  const lastApp = page.getByRole('region', { name: 'Device results', exact: true }).getByRole('link').last()
  await lastApp.scrollIntoViewIfNeeded()
  await expect(lastApp).toBeInViewport()
  const last = (await lastApp.boundingBox())!
  expect(last.x + last.width).toBeLessThan(startingPosition.x)
  expect(await dock.boundingBox()).toEqual(startingPosition)
})

test('a touch hold opens tile actions and a swipe leaves selection inactive', async ({
  page,
  browserName,
  hasTouch
}) => {
  test.skip(!hasTouch || browserName !== 'chromium', 'Uses Chromium touch input')
  await page.goto('/skeleton-contract-test?editor=device-inventory')
  const tile = page.getByRole('link', { name: /^Open Checkout terminal/ })
  await tile.scrollIntoViewIfNeeded()
  const box = (await tile.boundingBox())!
  const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
  const input = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: (typeof point)[]) =>
    input.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  const menu = page.getByRole('menu', { name: /^Actions for Checkout terminal/ })

  await touch('touchStart', [point])
  await touch('touchMove', [{ ...point, y: point.y - 45 }])
  await page.waitForTimeout(600)
  await expect(menu).toBeHidden()
  await touch('touchEnd', [])

  await tile.scrollIntoViewIfNeeded()
  const movedBox = (await tile.boundingBox())!
  await touch('touchStart', [{ x: point.x, y: Math.round(movedBox.y + movedBox.height / 2) }])
  await expect(menu).toBeVisible()
  await touch('touchEnd', [])
  await expect(menu).toBeVisible()
  await expect(page).toHaveURL(/editor=device-inventory$/)
  await menu.getByRole('menuitem', { name: 'Select device', exact: true }).tap()

  await expect(page.getByRole('button', { name: /^Select Checkout terminal/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /^Select Delivery tracker/ }).tap()
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Done', exact: true }).tap()
  await expect(tile).toBeVisible()
})

test('overview keeps refresh in the first row as device actions load on narrow screens', async ({ page }) => {
  const overview = page.locator('header').filter({ has: page.getByRole('heading', { name: 'Overview', exact: true }) })
  const create = overview.getByRole('link', { name: 'New virtual device' })
  const connect = overview.getByRole('link', { name: 'Connect device', exact: true })
  const refresh = overview.getByRole('button', { name: 'Refresh' })
  for (const width of [320, 390, 440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=overview')
    await expect(create).toHaveAttribute('href', '/devices/new?kind=managed')
    await expect(connect).toHaveAttribute('href', '/devices/new?kind=external')
    await expect(refresh).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const [createBox, connectBox, refreshBox] = await Promise.all([
      create.boundingBox(),
      connect.boundingBox(),
      refresh.boundingBox()
    ])
    const rowCenter = createBox!.y + createBox!.height / 2
    expect(connectBox!.y + connectBox!.height / 2, `Connect device at ${width}px`).toBeCloseTo(rowCenter)
    const title = await overview.getByRole('heading', { name: 'Overview', exact: true }).boundingBox()
    expect(refreshBox!.y + refreshBox!.height / 2).toBeCloseTo(title!.y + title!.height / 2)
    expect(createBox!.y).toBeGreaterThanOrEqual(refreshBox!.y + refreshBox!.height)
    expect(refreshBox!.x + refreshBox!.width).toBeLessThanOrEqual(width)
    await page.goto('/skeleton-contract-test?editor=workspace-search-overview')
    await expect(refresh).toBeDisabled()
    expect((await refresh.boundingBox())!.y).toBe(refreshBox!.y)
  }
})

test('overview recent shortcuts preserve visit order and handle empty or unavailable history', async ({ page }) => {
  let apps = recentApps
  let unavailable = false
  await page.route('**/api/bff/devices/recent', route =>
    route.fulfill({
      status: unavailable ? 503 : 200,
      json: unavailable
        ? { ok: false, error: { code: 'upstream_unavailable', message: 'Unavailable' }, requestId: 'preview' }
        : { ok: true, data: apps, requestId: 'preview' }
    })
  )
  await page.route('**/api/bff/platform/operations', route =>
    route.fulfill({
      json: {
        ok: true,
        data: { failedCount: 0, pendingCount: 0, activeRunCount: 0 },
        requestId: 'preview'
      }
    })
  )
  await page.route('**/api/bff/platform/resources', route =>
    route.fulfill({
      status: 503,
      json: { ok: false, error: { code: 'upstream_unavailable', message: 'Unavailable' }, requestId: 'preview' }
    })
  )
  await page.setViewportSize({ width: 2048, height: 1000 })
  await page.goto('/skeleton-contract-test?editor=overview')
  await expect(page.getByRole('heading', { name: 'Apps and devices' })).toHaveCount(0)
  const recent = page.getByRole('region', { name: 'Recently opened', exact: true })
  const shortcuts = recent.locator('a[href^="/devices/"]')
  await expect(shortcuts).toHaveCount(2)
  await expect(shortcuts.first()).toContainText('Warehouse scanner')
  await expect(shortcuts.first()).toHaveAttribute('href', '/devices/recent-2')
  const overviewTile = (await recent.locator('[data-app-tile]').first().boundingBox())!
  expect(overviewTile.width).toBeGreaterThanOrEqual(240)
  await expect(shortcuts.nth(1)).toContainText('Operations')
  await expect(shortcuts.nth(1)).toContainText('Administrator view')
  await shortcuts.nth(1).hover()
  await recent.getByRole('button', { name: 'Actions for Inventory worker · Operations' }).click()
  const menu = page.getByRole('menu', { name: 'Actions for Inventory worker · Operations' })
  await expect(menu.getByRole('menuitem', { name: 'Copy to my apps' })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Configuration' })).toHaveAttribute(
    'href',
    '/devices/recent-1?view=configuration'
  )
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  for (const width of [320, 390, 768, 820, 1024, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    await page.screenshot({
      path: `/tmp/rebroid-overview-recent-${width}-${test.info().project.name}.png`,
      fullPage: true,
      animations: 'disabled'
    })
  }
  apps = []
  await page.reload()
  await expect(recent).toContainText('you can find it here.')
  unavailable = true
  await page.reload()
  await expect(recent).toContainText('Recently opened devices could not be loaded', { timeout: 15_000 })
  await expect(recent.getByRole('link', { name: inventoryLabels.managed })).toHaveAttribute('href', '/devices')
})
