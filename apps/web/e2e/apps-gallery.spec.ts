import { expect, test } from '@playwright/test'
import { galleryPreviewApplications } from '../src/features/applications/list/apps-gallery-preview-data'
import { actionOk } from '../src/shared/actions/action-result'
import { inventoryLabels } from '../src/shared/model/applications/inventory-labels'
import { filterGrid } from './filter-grid'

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

test.beforeEach(async ({ page }) => {
  await page.route('**/api/bff/devices', route => route.fulfill({ json: actionOk(galleryPreviewApplications) }))
})

test('gallery hover previews show full portrait and landscape screenshots', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/api/bff/devices', route =>
    route.fulfill({
      json: actionOk(
        galleryPreviewApplications.map(app =>
          app.id === 'gallery-app-1' ? { ...app, status: 'running', lifecycleStage: 'ready' } : app
        )
      )
    })
  )
  for (const { width, height } of [
    { width: 600, height: 1200 },
    { width: 1200, height: 600 }
  ]) {
    await page.mouse.move(0, 0)
    await page.goto('/skeleton-contract-test?editor=apps-gallery-snapshot')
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
    const trigger = page.getByRole('link', { name: /^Open Warehouse scanner/ })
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
    const inventory = page.getByRole('list', { name: inventoryLabels.managed, exact: true })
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
  await expect(page.getByRole('list', { name: inventoryLabels.managed, exact: true })).toBeVisible()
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

test('the last app is reachable beside the desktop shortcut rail', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=apps-shortcuts-large')
  const dock = page.getByRole('complementary', { name: 'My shortcuts' })
  const scrollArea = page.getByRole('region', { name: `${inventoryLabels.managed} scroll area` })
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
  await scrollArea.evaluate(element => {
    element.scrollTop = element.scrollHeight
  })
  const lastApp = page.getByRole('link', { name: 'Open Device 1000', exact: true })
  await expect(lastApp).toBeInViewport()
  const last = (await lastApp.boundingBox())!
  expect(last.x + last.width).toBeLessThan(startingPosition.x)
  expect(await dock.boundingBox()).toEqual(startingPosition)
})

test('phone gallery controls share gutters in ready and loading states', async ({ page }) => {
  for (const width of [320, 384, 430]) {
    await page.setViewportSize({ width, height: 800 })
    for (const editor of ['apps-gallery', 'apps-gallery-loading']) {
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      await expect(page.getByRole('heading', { name: inventoryLabels.managed, exact: true })).toBeVisible()
      await expect(page.getByRole('navigation', { name: 'breadcrumb' })).toBeHidden()
      await expect(page.getByText(inventoryLabels.create, { exact: true })).toBeVisible()
      const filters = page.getByRole('button', { name: 'Filter & sort', exact: true })
      await expect(filters).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      const filter = (await filters.boundingBox())!
      const select = page.getByRole('button', { name: 'Select virtual devices', exact: true })
      await expect(select).toBeInViewport()
      if (editor === 'apps-gallery-loading') await expect(select).toBeDisabled()
      else await expect(select).toBeEnabled()
      expect(filter.width).toBeGreaterThanOrEqual(44)
      expect(filter.x).toBeGreaterThanOrEqual(0)
      expect(filter.x + filter.width).toBeLessThanOrEqual(width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    }
  }
})

test('gallery search, status, menus and visible selection work together without shifting tiles', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/skeleton-contract-test?editor=apps-gallery')
  await expect(page.getByRole('navigation', { name: 'breadcrumb' }).getByText(inventoryLabels.managed)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sort apps' })).toHaveCount(0)
  const tiles = page.locator('[data-app-tile]')
  await expect(tiles).toHaveCount(8)
  await expect(page.getByRole('group', { name: 'Active filters' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /^My apps|^Other users/ })).toHaveCount(0)
  await filterGrid(page, 'warehouse')
  await expect(tiles).toHaveCount(1)
  await expect(tiles).toContainText('Warehouse scanner')
  await page.getByRole('button', { name: 'Remove Contains text filter' }).click()
  await expect(tiles).toHaveCount(8)
  const appLink = page.getByRole('link', { name: 'Open Inventory worker', exact: true })
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) await appLink.hover()
  await page.getByRole('button', { name: 'Actions for Inventory worker', exact: true }).click()
  await expect(page.getByRole('menuitem', { name: 'Configuration' })).toHaveAttribute(
    'href',
    '/devices/gallery-app-0?view=configuration'
  )
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Actions for Inventory worker', exact: true })).toBeFocused()
  const filterButton = page.getByRole('button', { name: /^Filter & sort/ })
  await filterButton.click()
  const filterSheet = page.getByRole('dialog', { name: `Filter and sort ${inventoryLabels.managed.toLowerCase()}` })
  await expect(filterSheet.getByRole('radio', { name: 'Name A–Z' })).toBeChecked()
  await filterSheet.getByRole('radio', { name: 'Needs attention', exact: true }).check()
  await filterSheet.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(filterSheet).toBeHidden()
  await expect(filterButton).toBeFocused()
  await expect(tiles).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Remove Status filter' })).toBeVisible()
  await page.mouse.move(0, 0)
  await expect(tiles.first()).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(appLink).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) {
    await appLink.hover()
    await expect(appLink).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  }
  await page.mouse.move(0, 0)
  await page.screenshot({ path: `/tmp/rebroid-gallery-single-${test.info().project.name}.png`, fullPage: true })
  const original = await tiles.first().boundingBox()
  const selectApps = page.getByRole('button', { name: `Select ${inventoryLabels.managed.toLowerCase()}`, exact: true })
  const selectTile = page.getByRole('button', { name: 'Select Inventory worker', exact: true })
  if (await selectApps.isVisible()) {
    await selectApps.click()
    await expect(page.getByText('0 selected', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Done', exact: true })).toBeFocused()
    await selectTile.click()
  } else {
    await page.getByRole('button', { name: 'Actions for Inventory worker', exact: true }).click()
    await page.getByRole('menuitem', { name: 'Select app', exact: true }).click()
    await expect(selectTile).toBeFocused()
  }
  expect(await tiles.first().boundingBox()).toEqual(original)
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Actions', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Delete 1 item' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Delete 1 selected app?')
  await expect(dialog).toContainText('Inventory worker')
  await expect(dialog).not.toContainText('Warehouse scanner')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await filterGrid(page, 'does not exist')
  await expect(
    page.getByRole('heading', { name: `No matching ${inventoryLabels.managed.toLowerCase()}` })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Clear search and filters' }).click()
  await expect(tiles).toHaveCount(8)
})

test('a shared status URL opens the matching apps and can be cleared', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=apps-gallery&status=error')
  const tiles = page.locator('[data-app-tile]')
  const removeStatus = page.getByRole('button', { name: 'Remove Status filter' })
  await expect(tiles).toHaveCount(1)
  await expect(tiles).toContainText('Inventory worker')
  await expect(removeStatus).toBeVisible()
  await page.reload()
  await expect(tiles).toHaveCount(1)
  await removeStatus.click()
  await expect(tiles).toHaveCount(8)
  await expect(page).toHaveURL(
    url => url.searchParams.get('editor') === 'apps-gallery' && !url.searchParams.has('status')
  )
})

test('the in-progress URL includes stopping apps alongside provisioning and removal', async ({ page }) => {
  const apps = galleryPreviewApplications.map((app, index) => {
    if (index === 1) return { ...app, status: 'provisioning', lifecycleStage: 'queued' }
    if (index === 2) return { ...app, status: 'running', lifecycleStage: 'stopping' }
    if (index === 3) return { ...app, status: 'removing', lifecycleStage: 'removing' }
    return app
  })
  await page.route('**/api/bff/devices', route => route.fulfill({ json: actionOk(apps) }))
  await page.goto('/skeleton-contract-test?editor=apps-gallery&status=working')
  const tiles = page.locator('[data-app-tile]')
  await expect(tiles).toHaveCount(3)
  await expect(page.getByText('In progress', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove Status filter' })).toBeVisible()
  await expect(tiles.filter({ hasText: 'Checkout terminal' })).toContainText('Stopping')
})

test('admin ownership filters scope the same gallery and combine with status', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=apps-gallery')
  const tiles = page.locator('[data-app-tile]')
  const filters = page.getByRole('button', { name: /^Filter & sort/ })
  await filters.click()
  const sheet = page.getByRole('dialog', { name: `Filter and sort ${inventoryLabels.managed.toLowerCase()}` })
  const ownership = sheet.getByRole('radiogroup', { name: 'Ownership' })
  await ownership.getByRole('radio', { name: 'All owners' }).press('ArrowDown')
  await expect(ownership.getByRole('radio', { name: 'Owned by me' })).toBeChecked()
  await expect(ownership.getByRole('radio', { name: 'Owned by me' })).toBeFocused()
  await sheet.getByRole('radio', { name: 'Owned by others' }).check()
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(tiles).toHaveCount(1)
  await expect(tiles.first()).toContainText('Operations team')
  await expect(tiles.first()).toContainText(/stopped/i)
  await expect(page.getByRole('button', { name: 'Remove Ownership filter' })).toBeVisible()

  await filters.click()
  await sheet.getByRole('radio', { name: 'Needs attention' }).check()
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(
    page.getByRole('heading', { name: `No matching ${inventoryLabels.managed.toLowerCase()}` })
  ).toBeVisible()
  await page.getByRole('button', { name: 'Clear search and filters' }).click()
  await expect(tiles).toHaveCount(8)

  await filters.click()
  await sheet.getByRole('radio', { name: 'Owned by me' }).check()
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(tiles).toHaveCount(7)
  await page.getByRole('button', { name: 'Remove Ownership filter' }).click()
  await expect(tiles).toHaveCount(8)
})

test('sorting and selection stay usable on a 320px phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/skeleton-contract-test?editor=apps-gallery')
  const tiles = page.locator('[data-app-tile]')
  const controls = page.getByRole('button', { name: 'Filter & sort', exact: true })
  await controls.click()
  const sheet = page.getByRole('dialog', { name: `Filter and sort ${inventoryLabels.managed.toLowerCase()}` })
  const order = sheet.getByRole('radiogroup', { name: 'Sort by' })
  const ascending = order.getByRole('radio', { name: 'Name A–Z' })
  await expect(ascending).toBeChecked()
  await ascending.press('ArrowDown')
  await expect(order.getByRole('radio', { name: 'Name Z–A' })).toBeChecked()
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(sheet).toBeHidden()
  await expect(controls).toBeFocused()
  await expect(tiles.first()).toContainText('Warehouse scanner')
  const firstPosition = () => tiles.first().evaluate(tile => tile.getBoundingClientRect().top + scrollY)
  const beforeSelection = await firstPosition()
  await expect(
    page.getByRole('button', { name: `Select ${inventoryLabels.managed.toLowerCase()}`, exact: true })
  ).toBeVisible()
  if (await page.evaluate(() => matchMedia('(hover: hover)').matches)) await tiles.first().hover()
  await page.getByRole('button', { name: /^Actions for Warehouse scanner/ }).click()
  await page.getByRole('menuitem', { name: 'Select app', exact: true }).click()
  const count = page.getByText('1 selected', { exact: true })
  await expect(count).toBeVisible()
  await expect(page.getByRole('group', { name: 'Selection actions' })).toContainText('1 selected')
  const done = page.getByRole('button', { name: 'Done', exact: true })
  const actions = page.getByRole('button', { name: 'Actions', exact: true })
  const doneBox = (await done.boundingBox())!
  const actionsBox = (await actions.boundingBox())!
  expect(actionsBox.x + actionsBox.width).toBeLessThanOrEqual(doneBox.x)
  expect(doneBox.x + doneBox.width).toBeLessThanOrEqual(304)
  expect(await firstPosition()).toBe(beforeSelection)
  await actions.click()
  const menu = page.getByRole('menu', { name: 'Managed device actions' })
  await expect(menu.getByRole('menuitem', { name: 'Delete 1 item' })).toBeVisible()
  const menuBox = (await menu.boundingBox())!
  expect(menuBox.x).toBeGreaterThanOrEqual(0)
  expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(320)
  await page.keyboard.press('Escape')
  await expect(actions).toBeFocused()
  await done.click()
  await expect(page.getByRole('button', { name: 'Filter & sort' })).toBeVisible()
})

test('a touch hold opens tile actions and a swipe leaves selection inactive', async ({
  page,
  browserName,
  hasTouch
}) => {
  test.skip(!hasTouch || browserName !== 'chromium', 'Uses Chromium touch input')
  await page.goto('/skeleton-contract-test?editor=apps-gallery')
  const tile = page.getByRole('link', { name: 'Open Inventory worker', exact: true })
  await tile.scrollIntoViewIfNeeded()
  const box = (await tile.boundingBox())!
  const point = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) }
  const input = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: (typeof point)[]) =>
    input.send('Input.dispatchTouchEvent', { type, touchPoints: points })
  const menu = page.getByRole('menu', { name: 'Actions for Inventory worker' })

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
  await expect(page).toHaveURL(/editor=apps-gallery$/)
  await menu.getByRole('menuitem', { name: 'Select app', exact: true }).tap()

  await expect(page.getByRole('button', { name: 'Select Inventory worker' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Select Warehouse scanner' }).tap()
  await expect(page.getByText('2 selected', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Done', exact: true }).tap()
  await expect(tile).toBeVisible()
})

test('gallery and its loader fit small and large screens in every theme', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  for (const width of [390, 768, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=apps-gallery-loading')
    const loadingTile = page
      .getByRole('list', { name: inventoryLabels.managed, exact: true })
      .getByRole('listitem')
      .first()
    const loadingBox = await loadingTile.boundingBox()
    await expect(page.getByRole('button', { name: 'Filter & sort' })).toBeDisabled()
    await expect(loadingTile).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
    await page.goto('/skeleton-contract-test?editor=apps-gallery')
    await expect(page.locator('[data-app-tile]')).toHaveCount(8)
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.classList.remove('light', 'dark', 'oled')
        document.documentElement.classList.add(value)
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      const tile = page.locator('[data-app-tile]').first()
      expect((await tile.boundingBox())!.width).toBeGreaterThan(130)
      await page.screenshot({
        path: `/tmp/rebroid-gallery-${width}-${theme}-${test.info().project.name}.png`,
        animations: 'disabled'
      })
    }
    expect(await page.locator('[data-app-tile]').first().boundingBox()).toEqual(loadingBox)
  }
  expect(errors).toEqual([])
})

test('Overview and Apps keep the same heading and content edges when switching pages', async ({ page }) => {
  const main = page.getByRole('main')
  await page.route('**/api/bff/platform/operations', route =>
    route.fulfill({ json: actionOk({ failedCount: 1, pendingCount: 0, activeRunCount: 0, activeRuns: [] }) })
  )
  for (const width of [390, 1440, 2048, 2294]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=apps-gallery-shell')
    const appsTitle = await main.getByRole('heading', { name: inventoryLabels.managed, exact: true }).boundingBox()
    const gallery = await main.getByRole('list', { name: inventoryLabels.managed, exact: true }).boundingBox()
    await page.goto('/skeleton-contract-test?editor=overview')
    await expect(main.getByRole('heading', { name: `1 ${inventoryLabels.managedItem} needs attention` })).toBeVisible()
    const overviewTitle = await main.getByRole('heading', { name: 'Overview', exact: true }).boundingBox()
    const operations = await main.getByRole('region', { name: 'Operations', exact: true }).boundingBox()
    expect(overviewTitle!.x).toBe(appsTitle!.x)
    expect(operations!.x).toBe(gallery!.x)
    expect(operations!.width).toBe(gallery!.width)
  }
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
  await page.goto('/skeleton-contract-test?editor=apps-gallery')
  const galleryTile = (await page.locator('[data-app-tile]').first().boundingBox())!
  await page.goto('/skeleton-contract-test?editor=overview')
  await expect(page.getByRole('heading', { name: 'Apps and devices' })).toHaveCount(0)
  const recent = page.getByRole('region', { name: 'Recently opened', exact: true })
  const shortcuts = recent.locator('a[href^="/devices/"]')
  await expect(shortcuts).toHaveCount(2)
  await expect(shortcuts.first()).toContainText('Warehouse scanner')
  await expect(shortcuts.first()).toHaveAttribute('href', '/devices/recent-2')
  const overviewTile = (await recent.locator('[data-app-tile]').first().boundingBox())!
  expect(overviewTile.width).toBeGreaterThanOrEqual(240)
  expect(overviewTile.height).toBe(galleryTile.height)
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
