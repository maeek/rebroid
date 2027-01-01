import { expect } from '@playwright/test'
import { test } from './test'
import { startSelecting, stopSelecting } from './touch-selection'
import { hitArea } from './touch-target'

const widths = [390, 768, 1440, 2048]

test('collapsed app shortcuts keep full-size icons centered with corner status dots', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=console-shell&recentApps=1')

  const sidebar = page.getByRole('complementary', { name: 'Primary navigation' })
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(sidebar).toHaveCSS('width', '64px')
  for (const name of ['Starting app', 'Stopped app', 'Running app']) {
    const link = sidebar.getByRole('link', { name, exact: true })
    const icon = link.getByText(name.slice(0, 3).toUpperCase(), { exact: true })
    await expect(icon).toHaveCSS('width', '24px')
    const [rowBox, iconBox] = await Promise.all([link.boundingBox(), icon.boundingBox()])
    expect(Math.abs(iconBox!.x + iconBox!.width / 2 - rowBox!.x - rowBox!.width / 2)).toBeLessThan(1)
  }
  const running = sidebar.getByRole('link', { name: 'Running app', exact: true })
  await expect(running).toHaveAccessibleDescription('Virtual device · Running')
  const runningStatus = running.getByRole('img', { name: 'Running', exact: true })
  await expect(runningStatus).toHaveCSS('position', 'absolute')
  await expect(runningStatus).toHaveCSS('width', '6px')
})

test('app shortcuts keep equal row heights with a status symbol or Start action', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=console-shell&recentApps=1')

  const checkRows = async () => {
    const stopped = page.getByRole('listitem').filter({
      has: page.getByRole('link', { name: 'Stopped app', exact: true })
    })
    await expect(stopped.getByRole('button', { name: 'Start Stopped app' })).toBeAttached()
    for (const [name, status] of [
      ['Starting app', 'Booting Android'],
      ['Running app', 'Running']
    ]) {
      const row = page.getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) })
      await expect(row.getByTitle(status, { exact: true })).toBeAttached()
      expect(await row.evaluate(element => getComputedStyle(element).height)).toBe(
        await stopped.evaluate(element => getComputedStyle(element).height)
      )
    }
  }

  await checkRows()
  await page.setViewportSize({ width: 390, height: 800 })
  const more = page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'More' })
  await more.click()
  await checkRows()

  const drawer = page.getByRole('dialog', { name: 'Navigation' })
  const allApps = drawer.getByRole('link', { name: 'Machines', exact: true })
  const recentApp = drawer.getByRole('link', { name: 'Stopped app', exact: true })
  const recentRow = drawer.getByRole('listitem').filter({
    has: page.getByRole('link', { name: 'Stopped app', exact: true })
  })
  const rowHeight = '48px'
  await expect(allApps).toHaveCSS('height', rowHeight)
  await expect(recentRow).toHaveCSS('height', rowHeight)
  await expect(recentApp).toHaveCSS('height', rowHeight)

  await drawer.getByRole('button', { name: 'Close navigation' }).click()
  await expect(drawer).toBeHidden()
  await page.evaluate(() => history.replaceState(null, '', '/machines/android/stopped-app'))
  await expect(page).toHaveURL(/\/machines\/android\/stopped-app$/)
  await more.click()
  await expect(recentApp).toHaveAttribute('aria-current', 'page')
  await expect(recentRow).toHaveCSS('height', rowHeight)
  const start = recentRow.getByRole('button', { name: 'Start Stopped app' })
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    expect(Math.round((await start.boundingBox())!.height)).toBeGreaterThanOrEqual(44)
  }
})

test('the mobile navigation shows the current destination in the accent color', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/skeleton-contract-test?editor=console-shell')
  const machines = page
    .getByRole('navigation', { name: 'Mobile navigation' })
    .getByRole('link', { name: 'Machines', exact: true })
  await expect(machines).toBeVisible()
  await page.evaluate(() => history.replaceState(null, '', '/machines/android/inventory-worker'))
  await expect(machines).toHaveAttribute('aria-current', 'location')
  const accent = await page.evaluate(() => {
    const sample = document.createElement('span')
    sample.style.color = 'hsl(var(--primary))'
    document.body.append(sample)
    const color = getComputedStyle(sample).color
    sample.remove()
    return color
  })
  await expect(machines).toHaveCSS('color', accent)
  await expect(machines).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(machines.locator('[data-slot="mobile-navigation-icon"]')).not.toHaveCSS(
    'background-color',
    'rgba(0, 0, 0, 0)'
  )
})

test('the mobile navigation drawer follows a touch drag and dismisses', async ({ page, hasTouch, browserName }) => {
  test.skip(!hasTouch || browserName !== 'chromium', 'Uses Chromium touch input')
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/skeleton-contract-test?editor=console-shell&workflows=1')
  const navigation = page.getByRole('navigation', { name: 'Mobile navigation' })
  await expect(navigation.getByRole('link', { name: 'Machines', exact: true })).toHaveAttribute('href', '/machines')
  await expect(navigation.getByRole('link', { name: 'Workflows', exact: true })).toHaveAttribute(
    'href',
    '/automations/workflows'
  )
  const navBox = (await navigation.boundingBox())!
  expect(navBox.x).toBe(12)
  expect(navBox.x + navBox.width).toBe(390 - 12)
  expect(navBox.y + navBox.height).toBe(800 - 8)
  await expect(navigation).toHaveCSS('border-top-width', '0px')
  const reservedSpace = 800 - navBox.y + 8
  expect(await page.getByRole('main').evaluate(element => getComputedStyle(element.parentElement!).paddingBottom)).toBe(
    `${reservedSpace}px`
  )
  // Toasts stack from the top on phones, clear of the bottom navigation.
  await expect(page.getByRole('region', { name: 'Notifications' })).toHaveCSS('top', '8px')
  const more = navigation.getByRole('button', { name: 'More', exact: true })
  await more.tap()

  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true })
  await expect(drawer).toBeVisible()
  await drawer.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)))
  const before = (await drawer.boundingBox())!
  const title = (await drawer.getByRole('heading', { name: 'Navigation', exact: true }).boundingBox())!
  const close = drawer.getByRole('button', { name: 'Close navigation' })
  const closeIcon = (await close.locator('svg').boundingBox())!
  expect(title.y + title.height / 2).toBeCloseTo(closeIcon.y + closeIcon.height / 2)
  expect(title.x - before.x).toBeCloseTo(before.x + before.width - closeIcon.x - closeIcon.width)
  const point = { x: Math.round(before.x + before.width / 2), y: Math.round(before.y + 16) }
  const input = await page.context().newCDPSession(page)

  await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
  for (let offset = 20; offset <= 360; offset += 20) {
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ ...point, y: point.y + offset }]
    })
  }
  const during = (await drawer.boundingBox())!
  await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })

  expect(during.y - before.y).toBeGreaterThan(250)
  await expect(drawer).toBeHidden()
  await expect(more).toBeFocused()
  await more.tap()
  await drawer.getByRole('button', { name: 'Expand System menu' }).click()
  const lastLink = drawer.getByRole('link', { name: 'Backups' })
  await lastLink.scrollIntoViewIfNeeded()
  await expect(lastLink).toBeInViewport()
  await close.tap()
  await expect(drawer).toBeHidden()
  await expect(more).toBeFocused()
})

test('phone headers keep actions together and form controls inside the viewport', async ({ page }) => {
  for (const width of [320, 384, 430]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/skeleton-contract-test?editor=service-docker')
    const title = (await page.getByRole('heading', { name: 'Docker', exact: true }).boundingBox())!
    const breadcrumbs = (await page.getByRole('navigation', { name: 'breadcrumb' }).boundingBox())!
    const refresh = (await page.getByRole('button', { name: 'Refresh', exact: true }).boundingBox())!
    const refreshHit = await hitArea(page.getByRole('button', { name: 'Refresh', exact: true }))
    expect(refresh.x).toBeGreaterThan(breadcrumbs.x)
    expect(refresh.y).toBeLessThan(breadcrumbs.y + breadcrumbs.height)
    expect(refresh.y + refresh.height).toBeGreaterThan(breadcrumbs.y)
    expect(refresh.y + refresh.height).toBeLessThan(title.y)

    await page.goto('/skeleton-contract-test?editor=runtime')
    const registry = page.getByRole('textbox', { name: 'Image registry' })
    await registry.fill('registry.example:5000')
    const saveBar = page.getByRole('region', { name: 'Unsaved changes' })
    // The bar slides in, so measure both buttons once it has settled.
    await saveBar.evaluate(bar => Promise.all(bar.getAnimations({ subtree: true }).map(({ finished }) => finished)))
    await expect
      .poll(async () => {
        const discard = (await saveBar.getByRole('button', { name: 'Discard' }).boundingBox())!
        const save = (await saveBar.getByRole('button', { name: 'Save changes' }).boundingBox())!
        return Math.round(save.y + save.height / 2 - (discard.y + discard.height / 2))
      })
      .toBe(0)
    const save = (await saveBar.getByRole('button', { name: 'Save changes' }).boundingBox())!
    expect(save.x + save.width).toBeLessThanOrEqual(width - 12)
    const field = (await registry.boundingBox())!
    expect(field.x + field.width).toBeLessThanOrEqual(width - 16)
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
      expect(refreshHit.width).toBeGreaterThanOrEqual(44)
      expect(refreshHit.height).toBeGreaterThanOrEqual(44)
      expect((await hitArea(saveBar.getByRole('button', { name: 'Save changes' }))).height).toBeGreaterThanOrEqual(44)
      expect(field.height).toBeGreaterThanOrEqual(44)
      await expect(registry).toHaveCSS('font-size', '16px')
      await expect(page.locator('label[for="runtime-image-registry"]')).toHaveCSS('font-size', '16px')
      await expect(page.getByText(/Optional prefix for image names without a registry host/)).toHaveCSS(
        'font-size',
        '14px'
      )
    }
  }
})

test('app headings leave workflow actions to the Workflows view', async ({ page }) => {
  for (const editor of ['app-resource', 'app-resource-loading']) {
    await page.goto(`/skeleton-contract-test?editor=${editor}`)
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(
      page.getByRole('navigation', { name: 'App sections' }).getByText('Workflows', { exact: true })
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Run workflow', exact: true })).toHaveCount(0)
  }
})

test('configuration keeps the secondary actions menu beside the title on phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/skeleton-contract-test?editor=app-resource&view=configuration')
  const actions = page.getByRole('button', { name: 'Device actions' })
  const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!
  const menu = (await actions.boundingBox())!
  expect(menu.x).toBeGreaterThanOrEqual(title.x + title.width)
  expect(menu.x + menu.width).toBeLessThanOrEqual(320)
  expect(menu.y).toBeLessThan(title.y + title.height)
  expect(menu.y + menu.height).toBeGreaterThan(title.y)
  await actions.click()
  const profiles = page.getByRole('menuitem', { name: 'Profiles' })
  const deleteApp = page.getByRole('menuitem', { name: 'Delete app' })
  await expect(profiles).toHaveAttribute('href', /\/profiles$/)
  await expect(profiles).toHaveCSS('column-gap', '8px')
  await expect(deleteApp).toHaveCSS('column-gap', '8px')
  await deleteApp.click()
  await expect(page.getByRole('dialog', { name: 'Delete Inventory worker?' })).toBeVisible()
})

test('trigger creation uses consistent, searchable and keyboard accessible fields', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1100 })
    await page.goto('/skeleton-contract-test?editor=triggers')
    const table = page.getByRole('table')
    const before = await table.boundingBox()
    await startSelecting(page)
    await page.getByRole('checkbox', { name: 'Select current page' }).check()
    expect((await table.boundingBox())?.y).toBe(before?.y)
    await page.getByRole('checkbox', { name: 'Select current page' }).uncheck()
    await stopSelecting(page)
    await page.getByRole('button', { name: 'New schedule' }).click()
    const dialog = page.getByRole('dialog', { name: 'New schedule' })
    const workflow = dialog.getByRole('combobox', { name: /Workflow/ })
    await workflow.fill('inventory')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(workflow).toHaveValue('Daily inventory check')
    const target = dialog.getByRole('combobox', { name: /^Machine/ })
    await target.fill('Reports')
    await page.getByRole('option', { name: /Reports worker/ }).click()
    await expect(target).toHaveValue('Reports worker')
    await dialog.getByRole('combobox', { name: 'Frequency' }).click()
    await page.getByRole('option', { name: 'Every month', exact: true }).click()
    await expect(dialog.getByRole('spinbutton', { name: 'Day of month' })).toBeVisible()
    await expect(dialog.getByLabel('Time', { exact: true })).toBeVisible()
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
        document.documentElement.style.colorScheme = value === 'light' ? 'light' : 'dark'
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      await page.screenshot({
        path: test.info().outputPath(`rebroid-console-trigger-${width}-${theme}-${test.info().project.name}.png`),
        animations: 'disabled'
      })
    }
    await dialog.getByRole('button', { name: 'Cancel' }).click()
    const discard = page.getByRole('dialog', { name: 'Discard schedule draft?' })
    await discard.getByRole('button', { name: 'Discard draft' }).click()
    await expect(dialog).not.toBeVisible()
    await expect(page.getByRole('button', { name: 'New schedule' })).toBeFocused()
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    const filters = page.getByRole('dialog', { name: 'Filters' })
    await expect(filters.getByRole('combobox', { name: 'Target machine' })).toBeVisible()
    await expect(filters.getByRole('combobox', { name: 'State' })).toBeVisible()
    await filters.getByRole('button', { name: 'Done' }).click()
  }
  expect(errors).toEqual([])
})

test('network policies keep the same grid and filter geometry while loading', async ({ page }) => {
  const grid = page.getByRole('table')
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1100 })
    await page.goto('/skeleton-contract-test?editor=policies-loading')
    await expect
      .poll(() => grid.evaluate(table => parseFloat(table.style.width) >= table.parentElement!.clientWidth))
      .toBe(true)
    const header = await page.getByRole('columnheader').allTextContents()
    const loadingGrid = await grid.boundingBox()
    await expect(page.getByRole('button', { name: 'Sync all rules' })).toBeDisabled()
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await expect(page.getByRole('combobox', { name: 'Outbound access' })).toBeEnabled()
    await page.getByRole('button', { name: 'Done' }).click()
    await page.goto('/skeleton-contract-test?editor=policies')
    await expect.poll(() => page.getByRole('columnheader').allTextContents()).toEqual(header)
    await expect.poll(async () => (await grid.boundingBox())?.width).toBe(loadingGrid?.width)
    const readyGrid = await grid.boundingBox()
    expect(readyGrid?.x).toBe(loadingGrid?.x)
    expect(readyGrid?.y).toBe(loadingGrid?.y)
    await expect(page.locator('header').getByRole('status')).toHaveText('Healthy')
    await expect(page.getByText('Network policy agent is responding.')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Sync all rules' })).toBeEnabled()
    await expect(page.getByRole('link', { name: 'Inventory worker' })).toHaveAttribute(
      'href',
      '/machines/android/preview-app/network'
    )
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
        document.documentElement.style.colorScheme = value === 'light' ? 'light' : 'dark'
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    }
  }
})

test('the app Network view keeps its editor separate and accepts pasted destinations', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=app-resource-loading&view=network')
  await expect(page.getByRole('heading', { name: 'Firewall enforcement' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Network access' })).toBeVisible()
  if (page.viewportSize()!.width < 1024) {
    await expect(page.getByRole('button', { name: 'Device', exact: true })).toBeDisabled()
    await expect(page.getByLabel('Android device')).toBeAttached()
  } else {
    await expect(page.getByRole('complementary', { name: 'Android device' })).toBeVisible()
  }

  await page.goto('/skeleton-contract-test?editor=app-resource&view=network')
  const navigation = page.getByRole('navigation', { name: 'App sections' })
  await expect(navigation.getByRole('link', { name: 'Network', exact: true })).toHaveAttribute('aria-current', 'page')
  const saveBar = page.getByRole('region', { name: 'Unsaved changes' })
  await expect(saveBar).toHaveCount(0)
  const access = page.getByRole('region', { name: 'Network access', exact: true })
  const allowed = access.getByRole('list', { name: 'Allowed destinations' })
  await expect(allowed.locator('code')).toHaveText(['10.0.0.0/24'])
  await access.getByRole('textbox', { name: 'Add IPv4 destination' }).fill('192.0.2.10, 10.0.0.0/16')
  await access.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(allowed.locator('code')).toHaveText(['10.0.0.0/24', '192.0.2.10/32', '10.0.0.0/16'])
  await expect(saveBar.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  await saveBar.getByRole('button', { name: 'Discard' }).click()
  await expect(allowed.locator('code')).toHaveText(['10.0.0.0/24'])
  await expect(saveBar).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('resource titles wrap and the expanded sidebar remains scrollable to its last link', async ({ page }) => {
  await page.route('**/api/bff/shell/recent-devices', route =>
    route.fulfill({ json: { ok: true, data: [], requestId: 'preview' } })
  )
  for (const width of [390, 768, 1024, 1440, 2048]) {
    await page.setViewportSize({ width, height: 480 })
    await page.goto('/skeleton-contract-test?editor=console-shell&view=all-features')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('inventory-worker-'.repeat(8))
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    if (width >= 1024) {
      for (const group of ['Docker', 'Android', 'Networking', 'System', 'Integrations', 'Security']) {
        await page.getByRole('button', { name: `Expand ${group} menu` }).click()
      }
      const toggle = page.getByRole('button', { name: 'Collapse sidebar', exact: true })
      const header = await toggle.boundingBox()
      const sections = page.getByRole('list', { name: 'Administration sections' })
      const last = sections.getByRole('link').last()
      await expect(last).toHaveAccessibleName('Security audit')
      await last.scrollIntoViewIfNeeded()
      const link = await last.boundingBox()
      expect(link!.y + link!.height).toBeLessThanOrEqual(480)
      const sidebar = await page.getByRole('complementary', { name: 'Primary navigation' }).boundingBox()
      expect(sidebar!.x).toBe(8)
      expect(sidebar!.y).toBe(8)
      expect(sidebar!.y + sidebar!.height).toBe(472)
      expect(await toggle.boundingBox()).toEqual(header)
      await expect(page.getByRole('link', { name: 'Features', exact: true })).toHaveAttribute(
        'href',
        '/admin/system/features'
      )
      await expect(sections.getByRole('link', { name: 'Docker', exact: true })).toHaveAttribute('href', '/admin/docker')
      await expect(page.getByRole('link', { name: 'Display', exact: true })).toHaveAttribute(
        'href',
        '/admin/android/display'
      )
    } else {
      await page.getByRole('button', { name: 'More', exact: true }).click()
      const drawer = page.getByRole('dialog', { name: 'Navigation' })
      await drawer.getByRole('button', { name: 'Expand Android menu' }).click()
      await expect(drawer.getByRole('link', { name: 'Display', exact: true })).toHaveAttribute(
        'href',
        '/admin/android/display'
      )
      await page.keyboard.press('Escape')
      await expect(drawer).toBeHidden()
    }
  }
})

test('the account menu clears the sidebar rail', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=console-shell')
  const sidebar = page.getByRole('complementary', { name: 'Primary navigation' })
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(sidebar).toHaveCSS('width', '64px')
  const rail = (await sidebar.boundingBox())!
  const menu = page.getByRole('menu')
  const railAccount = sidebar.getByRole('button', { name: 'Account' })
  await railAccount.click()
  await expect(menu).toHaveAttribute('data-side', 'right')
  await expect(menu).toHaveAttribute('data-align', 'end')
  const anchor = (await railAccount.boundingBox())!
  await expect
    .poll(async () => {
      const box = (await menu.boundingBox())!
      return box.x >= rail.x + rail.width + 7 && Math.abs(box.y + box.height - anchor.y - anchor.height) <= 1
    })
    .toBe(true)
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(railAccount).toBeFocused()
})

test('Health sits in the System group in every navigation layout', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=console-shell')
  const sidebar = page.getByRole('complementary', { name: 'Primary navigation' })
  const server = sidebar.getByRole('button', { name: 'Expand System menu' })
  await expect(server).toHaveAccessibleDescription('Checking')
  await server.click()
  const health = sidebar.getByRole('link', { name: 'Health' })
  await expect(health).toHaveAttribute('href', '/admin/system/health')
  await expect(health).toHaveAccessibleDescription('Checking')
  await sidebar.getByRole('button', { name: 'Collapse System menu' }).click()
  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click()
  const rail = sidebar.getByRole('button', { name: 'System', exact: true })
  await expect(rail).toHaveAccessibleDescription(/Checking/)
  await rail.press('Enter')
  await expect(page.getByRole('menu').getByRole('menuitem', { name: 'Health' })).toHaveAttribute(
    'href',
    '/admin/system/health'
  )
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 800 })
  await page.getByRole('button', { name: 'More', exact: true }).click()
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Expand System menu' })
  ).toHaveAccessibleDescription('Checking')
})

test('desktop sidebar collapses to a navigable icon rail and persists', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=console-shell&view=all-features')
  const heading = page.getByRole('heading', { level: 1 })
  const sidebar = page.getByRole('complementary', { name: 'Primary navigation' })
  const start = (await heading.boundingBox())!
  const main = page.getByRole('main')
  const toggle = sidebar.getByRole('button', { name: 'Collapse sidebar' })
  const brand = sidebar.getByRole('link', { name: 'Rebroid', exact: true })
  const overview = sidebar.getByRole('link', { name: 'Administration', exact: true })
  await expect(brand).toHaveText('Rebroid')
  await expect(page.getByRole('banner')).toHaveCount(0)
  await expect(sidebar).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(sidebar).toHaveCSS('border-top-left-radius', '18px')
  const expanded = (await sidebar.boundingBox())!
  expect((await main.locator('header').boundingBox())!.y).toBe(8)
  await expect(sidebar).toHaveCSS('border-top-width', '0px')
  await expect(sidebar).toHaveCSS('box-shadow', 'none')
  const controls = sidebar.getByRole('group', { name: 'Navigation controls', exact: true })
  await expect(controls.getByRole('button', { name: 'Account' })).toBeVisible()
  const footer = (await controls.boundingBox())!
  expect(footer.y + footer.height).toBe(expanded.y + expanded.height)

  const expandedToggle = (await toggle.boundingBox())!
  const expandedOverview = (await overview.boundingBox())!
  expect(expandedToggle.x).toBeGreaterThan((await brand.boundingBox())!.x)
  if (await page.evaluate(() => matchMedia('(pointer: fine)').matches)) {
    await expect(toggle).not.toHaveAttribute('title', /.+/)
    await toggle.hover()
    const hint = page.getByText('Collapse sidebar', { exact: true })
    await expect(hint).toBeVisible()
    const toggleBox = (await toggle.boundingBox())!
    await expect
      .poll(async () => {
        const box = (await hint.boundingBox())!
        return Math.abs(box.x + box.width - toggleBox.x - toggleBox.width)
      })
      .toBeLessThanOrEqual(1)
    expect((await hint.boundingBox())!.y).toBeGreaterThan(toggleBox.y + toggleBox.height)
  }
  await page.mouse.move(450, 20)
  await page.screenshot({ path: test.info().outputPath('sidebar-expanded.png'), animations: 'disabled' })
  await page.locator('[data-sidebar-motion]').evaluate(node => {
    ;(node as HTMLElement).style.setProperty('--shell-sidebar-duration', '650ms')
  })
  await toggle.click()
  await expect
    .poll(async () =>
      sidebar.evaluate(node => {
        const width = node.getBoundingClientRect().width
        const contentInset = Number.parseFloat(getComputedStyle(document.querySelector('main')!).paddingLeft)
        return width > 64 && width < 288 && Math.abs(contentInset - width - 8) < 2
      })
    )
    .toBe(true)
  await expect(sidebar).toBeVisible()
  await expect(sidebar).toHaveCSS('width', '64px')
  const rail = (await sidebar.boundingBox())!
  expect(rail.x).toBe(expanded.x)
  expect(rail.y).toBe(expanded.y)
  expect(rail.height).toBe(expanded.height)
  await expect(main).toHaveCSS('padding-left', '72px')
  expect(start.x - (await heading.boundingBox())!.x).toBe(224)
  await expect(brand).toBeVisible()
  await expect(brand.getByText('Rebroid')).toHaveCSS('opacity', '0')
  const expandToggle = sidebar.getByRole('button', { name: 'Expand sidebar' })
  await expect(expandToggle).toBeFocused()
  await expect(expandToggle).toHaveAttribute('aria-expanded', 'false')
  const collapsedToggle = (await expandToggle.boundingBox())!
  const collapsedBrand = (await brand.boundingBox())!
  expect(collapsedToggle.y).toBe(expandedToggle.y)
  expect(collapsedToggle.x).toBeGreaterThanOrEqual(collapsedBrand.x + collapsedBrand.width)
  expect(collapsedToggle.x + collapsedToggle.width).toBeLessThanOrEqual((await heading.boundingBox())!.x)
  expect((await overview.boundingBox())!.y).toBe(expandedOverview.y)
  await page.mouse.move(450, 20)
  const canHover = await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)
  await expect(expandToggle).toHaveCSS('opacity', canHover ? '0' : '1')
  await page.screenshot({ path: test.info().outputPath('sidebar-rail.png'), animations: 'disabled' })
  if (canHover) {
    await brand.hover()
    await expect(expandToggle).toHaveCSS('opacity', '1')
    await expandToggle.hover()
    await expect(page.getByText('Expand sidebar', { exact: true })).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('sidebar-rail-hover.png'), animations: 'disabled' })
    await page.mouse.move(450, 20)
    await expect(expandToggle).toHaveCSS('opacity', '0')
  }
  const apps = sidebar.getByRole('link', { name: 'Machines', exact: true })
  await expect(apps).toHaveAttribute('href', '/machines')
  await expect(sidebar.getByRole('link', { name: 'New machine' })).toHaveAttribute('href', '/machines/new')
  if (await page.evaluate(() => matchMedia('(pointer: fine)').matches)) {
    const hint = page.locator('[data-slot="navigation-hint"]').filter({ hasText: 'Machines' })
    await apps.hover()
    await expect(hint).toBeVisible()
    await page.mouse.move(400, 5)
    await expect(hint).toBeHidden()
    await apps.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(apps).toBeFocused()
    await expect(hint).toBeVisible()
  }
  const access = sidebar.getByRole('button', { name: 'Security', exact: true })
  await access.press('Enter')
  const group = page.getByRole('menu')
  await expect(group).not.toHaveCSS(
    'background-color',
    await sidebar.evaluate(node => getComputedStyle(node).backgroundColor)
  )
  await expect(group).toHaveCSS('width', '224px')
  await expect(group).toHaveCSS('border-top-width', '1px')
  await expect.poll(async () => (await group.boundingBox())!.x - (rail.x + rail.width)).toBeGreaterThanOrEqual(7)
  await expect(group.getByRole('menuitem', { name: 'Users', exact: true })).toHaveAttribute(
    'href',
    '/admin/security/users'
  )
  await page.keyboard.press('Escape')
  await expect(group).toBeHidden()
  await expect(access).toBeFocused()
  if (await page.evaluate(() => matchMedia('(pointer: fine)').matches)) {
    await access.hover()
    await expect(group).toHaveAttribute('aria-label', 'Security')
    await expect(group).toHaveCSS('animation-name', 'none')
    const flyout = await group.elementHandle()
    await sidebar.getByRole('button', { name: 'Docker', exact: true }).hover()
    await expect(group).toHaveAttribute('aria-label', 'Docker')
    expect(await flyout.getAttribute('aria-label')).toBe('Docker')
    await expect(group.getByRole('menuitem', { name: 'Docker', exact: true })).toHaveAttribute('href', '/admin/docker')
    const containers = group.getByRole('menuitem', { name: 'Containers', exact: true })
    const item = (await containers.boundingBox())!
    await page.mouse.move(item.x + item.width / 2, item.y + item.height / 2, { steps: 12 })
    await expect(containers).toBeVisible()
    await page.mouse.move(450, 20)
    await expect(group).toBeHidden()
  } else {
    await access.tap()
    await expect(group).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(group).toBeHidden()
  }
  const collapsedResponse = await page.request.get(page.url())
  expect(await collapsedResponse.text()).toContain('data-sidebar-collapsed="true"')
  await page.reload()
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await expect(sidebar).toHaveCSS('width', '64px')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await brand.focus()
  await page.keyboard.press('Tab')
  await expect(expandToggle).toBeFocused()
  await expect(expandToggle).toHaveCSS('opacity', '1')
  await page.keyboard.press('Enter')
  await expect(sidebar).toHaveCSS('width', '288px')
  await expect(toggle).toBeFocused()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(sidebar).toHaveCSS('transition-property', 'none')
  await expect(main).toHaveCSS('transition-property', 'none')
  const expandedResponse = await page.request.get(page.url())
  expect(await expandedResponse.text()).toContain('data-sidebar-collapsed="false"')
  await page.setViewportSize({ width: 390, height: 900 })
  await expect(sidebar).toBeHidden()
  await expect(page.getByRole('banner')).toHaveCount(0)
  const mobileNavigation = page.getByRole('navigation', { name: 'Mobile navigation' })
  await expect(mobileNavigation.getByRole('link', { name: 'Workflows', exact: true })).toHaveAttribute(
    'href',
    '/automations/workflows'
  )
  await mobileNavigation.getByRole('button', { name: 'More' }).click()
  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true })
  await expect(drawer.getByText('Rebroid', { exact: true })).toBeVisible()
  await expect(drawer.getByRole('button', { name: /^Account:/ })).toBeAttached()
  await expect(drawer.getByRole('link', { name: 'Machines', exact: true })).toBeVisible()
  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(drawer).toBeHidden()
  await expect(mobileNavigation).toBeHidden()
  await expect(sidebar.getByRole('button', { name: 'Account' })).toBeVisible()
  // With workflows off, the phone bar offers the active runs the account may inspect instead.
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/skeleton-contract-test?editor=console-shell')
  await expect(mobileNavigation.getByRole('link', { name: 'Active runs', exact: true })).toHaveAttribute(
    'href',
    '/automations/runs/active'
  )
  await expect(mobileNavigation.getByRole('link', { name: 'Workflows', exact: true })).toHaveCount(0)
})

test('a saved sidebar preference is visible before hydration', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.context().addCookies([{ name: 'rebroid-sidebar-collapsed', value: 'true', url: baseURL }])
  const scriptChunks = '**/_next/static/**/*.js'
  await page.route(scriptChunks, route => route.abort())
  await page.goto('/skeleton-contract-test?editor=console-shell', { waitUntil: 'load' })
  const sidebar = page.getByRole('complementary', { name: 'Primary navigation' })
  await expect(page.locator('[data-sidebar-collapsed]')).toHaveAttribute('data-sidebar-collapsed', 'true')
  await expect(sidebar).toHaveCSS('width', '64px')
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await expect(page.getByRole('main')).toHaveCSS('padding-left', '72px')
})

test('console anchor offsets account for the preview inset', async ({ page }) => {
  for (const { editor, anchors, mobileOffset, desktopOffset } of [
    { editor: 'services-all', anchors: ['firewall'], mobileOffset: 96, desktopOffset: 40 },
    { editor: 'features', anchors: ['feature.ocr'], mobileOffset: 96, desktopOffset: 40 }
  ]) {
    await page.setViewportSize({ width: 390, height: 800 })
    await page.goto(`/skeleton-contract-test?editor=${editor}`)
    for (const id of anchors) {
      await expect(page.locator(`[id="${id}"]`)).toHaveCSS('scroll-margin-top', `${mobileOffset}px`)
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    for (const id of anchors) {
      await expect(page.locator(`[id="${id}"]`)).toHaveCSS('scroll-margin-top', `${desktopOffset}px`)
    }
  }
})

test('the user creation shortcut opens and clears the existing dialog', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=users-list&create=1')
  const dialog = page.getByRole('dialog', { name: 'Create user' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page).toHaveURL(/\?editor=users-list$/)
  await page.getByRole('button', { name: 'New user' }).click()
  await expect(dialog).toBeVisible()
})

test('Files opens Downloads and keeps folder navigation available on narrow and wide layouts', async ({
  page
}, testInfo) => {
  const downloads = '/data/media/0/Download'
  await page.route('**/api/bff/devices/*/runtime/files?*', route => {
    const path = new URL(route.request().url()).searchParams.get('path')
    const data =
      path === downloads
        ? [
            {
              name: 'Reports',
              path: `${downloads}/Reports`,
              type: 'directory',
              sizeBytes: null,
              itemCount: null,
              modifiedAt: null
            },
            {
              name: 'summary.csv',
              path: `${downloads}/summary.csv`,
              type: 'file',
              sizeBytes: 2148,
              itemCount: null,
              modifiedAt: '2026-11-01T10:22:00Z'
            }
          ]
        : []
    return route.fulfill({ json: { ok: true, data, requestId: 'preview' } })
  })
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=app-resource&view=files')
    const path = page.getByRole('navigation', { name: 'Current folder' })
    await expect(path.locator('[aria-current]')).toHaveText('Downloads')
    await expect(page.getByRole('button', { name: 'summary.csv', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: testInfo.outputPath(`files-${width}.png`) })
    await page.getByRole('button', { name: 'Reports', exact: true }).click()
    await expect(path.locator('[aria-current]')).toHaveText('Reports')
    await expect(page.getByRole('heading', { name: 'This folder is empty' })).toBeVisible()
    await path.getByRole('button', { name: 'Downloads', exact: true }).click()
    await expect(page.getByRole('button', { name: 'summary.csv', exact: true })).toBeVisible()
  }
})
