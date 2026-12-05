import { expect, test } from '@playwright/test'
import { inventoryLabels } from '../src/shared/model/applications/inventory-labels'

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
  await expect(running).toHaveAccessibleDescription('Running')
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
  const allApps = drawer.getByRole('link', { name: inventoryLabels.managedLink, exact: true })
  const recentApp = drawer.getByRole('link', { name: 'Stopped app', exact: true })
  const recentRow = drawer.getByRole('listitem').filter({
    has: page.getByRole('link', { name: 'Stopped app', exact: true })
  })
  const rowHeight = '48px'
  await expect(allApps).toHaveCSS('height', rowHeight)
  await expect(recentRow).toHaveCSS('height', rowHeight)
  await expect(recentApp).toHaveCSS('height', rowHeight)

  await page.evaluate(() => history.replaceState(null, '', '/apps/stopped-app'))
  await expect(drawer).toBeHidden()
  await more.click()
  await expect(recentApp).toHaveAttribute('aria-current', 'page')
  await expect(recentRow).toHaveCSS('height', rowHeight)
  const start = recentRow.getByRole('button', { name: 'Start Stopped app' })
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    expect((await start.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  }
})

test('the mobile navigation drawer follows a touch drag and dismisses', async ({ page, hasTouch, browserName }) => {
  test.skip(!hasTouch || browserName !== 'chromium', 'Uses Chromium touch input')
  await page.setViewportSize({ width: 390, height: 800 })
  await page.goto('/skeleton-contract-test?editor=console-shell&workflows=1')
  const navigation = page.getByRole('navigation', { name: 'Mobile navigation' })
  await expect(navigation.getByRole('link', { name: inventoryLabels.mobileManaged, exact: true })).toHaveAttribute(
    'href',
    '/apps'
  )
  await expect(navigation.getByRole('link', { name: 'Workflows', exact: true })).toHaveAttribute('href', '/automations')
  const navBox = (await navigation.boundingBox())!
  expect(navBox.x).toBe(12)
  expect(navBox.x + navBox.width).toBe(390 - 12)
  expect(navBox.y + navBox.height).toBe(800 - 8)
  await expect(navigation).toHaveCSS('border-top-width', '0px')
  const reservedSpace = 800 - navBox.y + 8
  expect(await page.getByRole('main').evaluate(element => getComputedStyle(element.parentElement!).paddingBottom)).toBe(
    `${reservedSpace}px`
  )
  await expect(page.getByRole('region', { name: 'Notifications' })).toHaveCSS('bottom', `${reservedSpace}px`)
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
  const lastLink = drawer.getByRole('link', { name: 'Maintenance tasks' })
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
    expect(refresh.x).toBeGreaterThan(breadcrumbs.x)
    expect(refresh.y).toBeLessThan(breadcrumbs.y + breadcrumbs.height)
    expect(refresh.y + refresh.height).toBeGreaterThan(breadcrumbs.y)
    expect(refresh.y + refresh.height).toBeLessThan(title.y)

    await page.goto('/skeleton-contract-test?editor=runtime')
    const discard = (await page.getByRole('button', { name: 'Discard changes' }).boundingBox())!
    const save = (await page.getByRole('button', { name: 'Save', exact: true }).boundingBox())!
    expect(save.y).toBe(discard.y)
    expect(save.x + save.width).toBeLessThanOrEqual(width - 16)
    const registry = page.getByRole('textbox', { name: 'Image registry' })
    const field = (await registry.boundingBox())!
    expect(field.x + field.width).toBeLessThanOrEqual(width - 16)
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
      expect(refresh.width).toBeGreaterThanOrEqual(44)
      expect(refresh.height).toBeGreaterThanOrEqual(44)
      expect(save.height).toBeGreaterThanOrEqual(44)
      expect(field.height).toBeGreaterThanOrEqual(44)
      await expect(registry).toHaveCSS('font-size', '16px')
      await expect(page.locator('label[for="runtime-image-registry"]')).toHaveCSS('font-size', '16px')
      await expect(page.getByText('Optional prefix for image names without a registry host.')).toHaveCSS(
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

test('configuration keeps Save next to the secondary actions menu on phones', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await page.goto('/skeleton-contract-test?editor=app-resource&view=configuration')
  const save = page.getByRole('button', { name: 'Save', exact: true })
  const actions = page.getByRole('button', { name: 'More configuration actions' })
  expect((await save.boundingBox())!.y).toBe((await actions.boundingBox())!.y)
  await actions.click()
  const profiles = page.getByRole('menuitem', { name: 'Profiles' })
  const deleteApp = page.getByRole('menuitem', { name: 'Delete app' })
  await expect(profiles).toHaveAttribute('href', /view=profiles/)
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
    await page.getByRole('checkbox', { name: 'Select current page' }).check()
    expect((await table.boundingBox())?.y).toBe(before?.y)
    await page.getByRole('checkbox', { name: 'Select current page' }).uncheck()
    await page.getByRole('button', { name: 'New schedule' }).click()
    const dialog = page.getByRole('dialog', { name: 'New schedule' })
    const target = dialog.getByRole('combobox', { name: /Target device/ })
    await target.fill('Reports')
    await page.getByRole('option', { name: /Reports worker/ }).click()
    await expect(target).toHaveValue('Reports worker')
    const workflow = dialog.getByRole('combobox', { name: /Workflow/ })
    await workflow.fill('inventory')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(workflow).toHaveValue('Daily inventory check')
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
    await expect(filters.getByRole('combobox', { name: 'Target device' })).toBeVisible()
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
    const header = await page.getByRole('columnheader').allTextContents()
    await expect
      .poll(() => grid.evaluate(table => parseFloat(table.style.width) >= table.parentElement!.clientWidth))
      .toBe(true)
    const loadingGrid = await grid.boundingBox()
    await expect(page.getByRole('button', { name: 'Sync all rules' })).toBeDisabled()
    await page.getByRole('button', { name: 'Filters', exact: true }).click()
    await expect(page.getByRole('combobox', { name: 'Outbound access' })).toBeEnabled()
    await page.getByRole('button', { name: 'Done' }).click()
    await page.goto('/skeleton-contract-test?editor=policies')
    expect(await page.getByRole('columnheader').allTextContents()).toEqual(header)
    await expect.poll(async () => (await grid.boundingBox())?.width).toBe(loadingGrid?.width)
    const readyGrid = await grid.boundingBox()
    expect(readyGrid?.x).toBe(loadingGrid?.x)
    expect(readyGrid?.y).toBe(loadingGrid?.y)
    await expect(page.locator('header').getByRole('status')).toHaveText('Healthy')
    await expect(page.getByText('Network policy agent is responding.')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Sync all rules' })).toBeEnabled()
    await expect(page.getByRole('link', { name: 'Inventory worker' })).toHaveAttribute(
      'href',
      '/apps/preview-app?view=network'
    )
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
        document.documentElement.style.colorScheme = value === 'light' ? 'light' : 'dark'
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      await page.screenshot({
        path: `/tmp/rebroid-console-policies-${width}-${theme}-${test.info().project.name}.png`,
        animations: 'disabled'
      })
    }
  }
})

test('the app Network view keeps its editor separate and accepts pasted destinations', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=app-resource-loading&view=network')
  await expect(page.getByRole('heading', { name: 'Firewall enforcement' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save network access' })).toBeDisabled()
  if (page.viewportSize()!.width < 1024) {
    await expect(page.getByRole('button', { name: 'Device', exact: true })).toBeDisabled()
    await expect(page.getByLabel('Android device')).toBeAttached()
  } else {
    await expect(page.getByRole('complementary', { name: 'Android device' })).toBeVisible()
  }

  await page.goto('/skeleton-contract-test?editor=app-resource&view=network')
  const navigation = page.getByRole('navigation', { name: 'App sections' })
  await expect(navigation.getByRole('link', { name: 'Network', exact: true })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
  const save = page.getByRole('button', { name: 'Save network access' })
  await expect(save).toBeDisabled()
  const destinations = page.getByRole('textbox', { name: 'Additional IPv4 destinations' })
  await expect(destinations).toHaveValue('10.0.0.0/24')
  await destinations.fill('192.0.2.10, 10.0.0.0/16')
  await expect(save).toBeEnabled()
  await page.getByRole('button', { name: 'Discard changes' }).click()
  await expect(destinations).toHaveValue('10.0.0.0/24')
  await expect(save).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})

test('resource titles wrap and the expanded sidebar remains scrollable to its last link', async ({ page }) => {
  await page.route('**/api/bff/shell/recent-devices', route =>
    route.fulfill({ json: { ok: true, data: [], requestId: 'preview' } })
  )
  for (const width of [390, 768, 1024, 1440, 2048]) {
    await page.setViewportSize({ width, height: 480 })
    await page.goto('/skeleton-contract-test?editor=console-shell')
    await expect(page.getByRole('heading', { level: 1 })).toContainText('inventory-worker-'.repeat(8))
    await expect(page.getByRole('button', { name: 'Remove', exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    if (width >= 1024) {
      for (const group of ['Docker', 'Users & groups', 'System']) {
        const collapse = page.getByRole('button', { name: `Collapse ${group} menu` })
        await expect(collapse).toHaveAttribute('aria-expanded', 'true')
        await collapse.click()
        const expand = page.getByRole('button', { name: `Expand ${group} menu` })
        await expect(expand).toHaveAttribute('aria-expanded', 'false')
        await expand.click()
      }
      const toggle = page.getByRole('button', { name: 'Collapse sidebar', exact: true })
      const header = await toggle.boundingBox()
      const maintenance = page.getByRole('link', { name: 'Maintenance tasks', exact: true })
      await maintenance.scrollIntoViewIfNeeded()
      const link = await maintenance.boundingBox()
      expect(link!.y + link!.height).toBeLessThanOrEqual(480)
      const sidebar = await page.getByRole('complementary', { name: 'Primary navigation' }).boundingBox()
      expect(sidebar!.x).toBe(8)
      expect(sidebar!.y).toBe(8)
      expect(sidebar!.y + sidebar!.height).toBe(472)
      expect(await toggle.boundingBox()).toEqual(header)
      await expect(page.getByRole('link', { name: 'Feature management', exact: true })).toHaveAttribute(
        'href',
        '/platform/features'
      )
      await expect(page.getByRole('link', { name: 'Docker', exact: true })).toHaveAttribute('href', '/runtime/docker')
      await expect(page.getByRole('link', { name: 'Casting', exact: true })).toHaveAttribute(
        'href',
        '/platform/casting'
      )
      await expect(page.getByRole('link', { name: 'Create user', exact: true })).toHaveAttribute(
        'href',
        '/security/users?create=1'
      )
      await expect(page.getByRole('link', { name: 'Create group', exact: true })).toHaveAttribute(
        'href',
        '/security/groups?create=1'
      )
      await expect(page.getByRole('link', { name: 'Build image', exact: true })).toHaveCount(0)
    } else {
      await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'More' }).click()
      const drawer = page.getByRole('dialog', { name: 'Navigation' })
      await expect(drawer.getByRole('link', { name: 'Casting', exact: true })).toHaveAttribute(
        'href',
        '/platform/casting'
      )
      await expect(drawer.getByRole('link', { name: 'Docker', exact: true })).toHaveAttribute('href', '/runtime/docker')
      for (const group of ['Docker', 'Users & groups', 'System']) {
        await expect(drawer.getByRole('button', { name: `Collapse ${group} menu` })).toHaveAttribute(
          'aria-expanded',
          'true'
        )
      }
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

test('service health labels and rail dots stay with navigation in the sidebar, rail, and drawer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=console-shell')
  const sidebar = page.getByRole('complementary', { name: 'Primary navigation' })
  const footer = sidebar.getByRole('group', { name: 'Navigation controls' })
  await expect(footer.getByRole('button', { name: /^Service status:/ })).toHaveCount(0)
  await expect(footer.getByRole('button', { name: /^Account:/ })).toBeVisible()

  const health = '[data-slot="navigation-health"]'
  for (const name of ['Casting', 'Docker', 'Services']) {
    const link = sidebar.getByRole('link', { name, exact: true })
    await expect(link).toHaveAccessibleDescription('Checking')
    await link.scrollIntoViewIfNeeded()
    const linkBox = (await link.boundingBox())!
    const healthBox = (await link.locator(health).boundingBox())!
    await expect(link.locator(health)).toHaveText('Checking')
    expect(healthBox.x).toBeGreaterThan(linkBox.x)
    expect(healthBox.x + healthBox.width).toBeLessThanOrEqual(linkBox.x + linkBox.width)
    if (name === 'Docker') {
      const toggleBox = (await sidebar.getByRole('button', { name: 'Collapse Docker menu' }).boundingBox())!
      expect(healthBox.x + healthBox.width).toBeLessThan(toggleBox.x)
    }
  }

  if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
    const popup = page.locator('[data-slot="navigation-hint"]').filter({
      hasText: 'Waiting for the first health check.'
    })
    for (const name of ['Casting', 'Docker', 'Services']) {
      const link = sidebar.getByRole('link', { name, exact: true })
      await link.hover()
      await expect(popup).toBeVisible()
      await expect
        .poll(async () => {
          const [row, hint, panel] = await Promise.all([link.boundingBox(), popup.boundingBox(), sidebar.boundingBox()])
          return row && hint && panel
            ? { topOffset: Math.round(hint.y - row.y), sidebarGap: Math.round(hint.x - panel.x - panel.width) }
            : null
        })
        .toEqual({ topOffset: 0, sidebarGap: 8 })
      await page.keyboard.press('Escape')
    }
  }

  const systemSection = sidebar.getByRole('button', { name: /^(Collapse|Expand) System menu$/ })
  const systemLink = sidebar.getByRole('link', { name: 'System', exact: true })
  await expect(systemLink).toHaveAttribute('href', '/system/resources')
  await expect(sidebar.getByRole('link', { name: 'Resource usage' })).toHaveCount(0)
  await expect(systemSection.locator(health)).toHaveCount(0)
  await expect(systemLink.locator(health)).toHaveCount(0)
  await systemSection.click()
  await expect(systemLink.locator(health)).toBeVisible()
  await expect(sidebar.getByRole('link', { name: 'Services' })).toHaveCount(0)
  await systemSection.click()
  await expect(systemLink.locator(health)).toHaveCount(0)
  await expect(sidebar.getByRole('link', { name: 'Services' }).locator(health)).toBeVisible()

  await sidebar.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(sidebar).toHaveCSS('width', '64px')
  const railHealth = sidebar.getByRole('link', { name: 'Casting' }).locator(health)
  await expect(railHealth).toHaveCSS('position', 'absolute')
  await expect(railHealth).toHaveCSS('width', '6px')
  await expect(railHealth).toHaveText('')
  await expect(sidebar.getByRole('button', { name: 'Docker' }).locator(health)).toBeVisible()
  const system = sidebar.getByRole('button', { name: 'System' })
  const administration = sidebar.getByRole('list').filter({
    has: page.getByRole('button', { name: 'System', exact: true })
  })
  await expect(administration).toHaveCSS('border-bottom-width', '0px')
  await expect(system.locator(health)).toBeVisible()
  await system.press('Enter')
  const systemMenu = page.getByRole('menu', { name: 'System' })
  await expect(systemMenu).toBeVisible()
  await expect(administration).toHaveCSS('border-bottom-width', '0px')
  await expect(administration).toHaveCSS('margin-bottom', '0px')
  if (await page.evaluate(() => matchMedia('(pointer: fine)').matches)) {
    await expect(systemMenu).toContainText('Waiting for the first health check.')
  }
  const overview = systemMenu.getByRole('menuitem', { name: 'Overview' })
  await expect(overview).toHaveAttribute('href', '/system/resources')
  await expect(overview.locator(health)).toHaveCount(0)
  await expect(systemMenu.getByRole('menuitem', { name: 'Services' }).locator(health)).toBeVisible()
  await expect(system.locator(health)).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(system).toBeFocused()
  await expect(system.locator(health)).toBeVisible()
  if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
    await sidebar.getByRole('button', { name: 'Docker', exact: true }).hover()
    await expect(page.getByRole('menu', { name: 'Docker' })).toBeVisible()
    await expect(administration).toHaveCSS('border-bottom-width', '0px')
    await expect(administration).toHaveCSS('margin-bottom', '0px')
    await page.mouse.move(450, 20)
  }

  await page.setViewportSize({ width: 320, height: 640 })
  await expect(page.getByRole('banner')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('button', { name: 'More' }).click()
  const drawer = page.getByRole('dialog', { name: 'Navigation' })
  await expect(drawer.getByRole('button', { name: /^Account:/ })).toBeInViewport()
  await expect(drawer.getByRole('link', { name: 'Services' }).locator(health)).toBeVisible()
  const drawerSystem = drawer.getByRole('link', { name: 'System', exact: true })
  await expect(drawerSystem).toHaveAttribute('href', '/system/resources')
  await drawer.getByRole('button', { name: 'Collapse System menu' }).click()
  await expect(drawerSystem.locator(health)).toBeVisible()
  await expect(drawer.getByRole('link', { name: 'Services' })).toHaveCount(0)
})

test('desktop sidebar collapses to a navigable icon rail and persists', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=console-shell')
  const heading = page.getByRole('heading', { level: 1 })
  const sidebar = page.getByRole('complementary', { name: 'Primary navigation' })
  const start = (await heading.boundingBox())!
  const main = page.getByRole('main')
  const toggle = sidebar.getByRole('button', { name: 'Collapse sidebar' })
  const brand = sidebar.getByRole('link', { name: 'Rebroid', exact: true })
  const overview = sidebar.getByRole('link', { name: 'Overview', exact: true })
  await expect(brand).toHaveText('Rebroid')
  await expect(page.getByRole('banner')).toHaveCount(0)
  await expect(sidebar).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(sidebar).toHaveCSS('border-top-left-radius', '14px')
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
  const apps = sidebar.getByRole('link', { name: inventoryLabels.managedLink, exact: true })
  await expect(apps).toHaveAttribute('href', '/apps')
  await expect(sidebar.getByRole('link', { name: inventoryLabels.create, exact: true })).toHaveAttribute(
    'href',
    '/apps/new'
  )
  if (await page.evaluate(() => matchMedia('(pointer: fine)').matches)) {
    const hint = page.locator('[data-slot="navigation-hint"]').filter({ hasText: inventoryLabels.managedLink })
    await apps.hover()
    await expect(hint).toBeVisible()
    await page.mouse.move(400, 5)
    await expect(hint).toBeHidden()
    await apps.press('Shift+Tab')
    await page.keyboard.press('Tab')
    await expect(apps).toBeFocused()
    await expect(hint).toBeVisible()
  }
  const access = sidebar.getByRole('button', { name: 'Users & groups', exact: true })
  await access.press('Enter')
  const group = page.getByRole('menu')
  await expect(group).not.toHaveCSS(
    'background-color',
    await sidebar.evaluate(node => getComputedStyle(node).backgroundColor)
  )
  await expect(group).toHaveCSS('width', '224px')
  await expect(group).toHaveCSS('border-top-width', '1px')
  await expect.poll(async () => (await group.boundingBox())!.x - (rail.x + rail.width)).toBeGreaterThanOrEqual(7)
  await expect(group.getByRole('menuitem', { name: 'Users', exact: true })).toHaveAttribute('href', '/security/users')
  await expect(group.getByRole('menuitem', { name: 'Create user', exact: true })).toHaveAttribute(
    'href',
    '/security/users?create=1'
  )
  await page.keyboard.press('Escape')
  await expect(group).toBeHidden()
  await expect(access).toBeFocused()
  if (await page.evaluate(() => matchMedia('(pointer: fine)').matches)) {
    await access.hover()
    await expect(group).toHaveAttribute('aria-label', 'Users & groups')
    await expect(group).toHaveCSS('animation-name', 'none')
    const flyout = await group.elementHandle()
    await sidebar.getByRole('button', { name: 'Docker', exact: true }).hover()
    await expect(group).toHaveAttribute('aria-label', 'Docker')
    expect(await flyout.getAttribute('aria-label')).toBe('Docker')
    await expect(group.getByRole('menuitem', { name: 'Overview', exact: true })).toHaveAttribute(
      'href',
      '/runtime/docker'
    )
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
  await expect(mobileNavigation.getByRole('link', { name: 'Workflows', exact: true })).toHaveCount(0)
  await mobileNavigation.getByRole('button', { name: 'More' }).click()
  const drawer = page.getByRole('dialog', { name: 'Navigation', exact: true })
  await expect(drawer.getByText('Rebroid', { exact: true })).toBeVisible()
  await expect(drawer.getByRole('region', { name: 'Account' })).toBeAttached()
  await expect(drawer.getByRole('link', { name: inventoryLabels.managedLink })).toBeVisible()
  await page.setViewportSize({ width: 1024, height: 900 })
  await expect(drawer).toBeHidden()
  await expect(mobileNavigation).toBeHidden()
  await expect(sidebar.getByRole('button', { name: 'Account' })).toBeVisible()
})

test('a saved sidebar preference is visible before hydration', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.context().addCookies([{ name: 'rebroid-sidebar-collapsed', value: 'true', url: baseURL }])
  const scriptChunks = '**/_next/static/**/*.js'
  await page.route(scriptChunks, route => route.abort())
  await page.goto('/skeleton-contract-test?editor=console-shell')
  const sidebar = page.getByRole('complementary', { name: 'Primary navigation' })
  await expect(page.locator('[data-sidebar-collapsed]')).toHaveAttribute('data-sidebar-collapsed', 'true')
  await expect(sidebar).toHaveCSS('width', '64px')
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await expect(page.getByRole('main')).toHaveCSS('padding-left', '72px')
})

test('console anchor offsets account for the preview inset', async ({ page }) => {
  for (const { editor, anchors, mobileOffset, desktopOffset } of [
    {
      editor: 'general',
      anchors: ['appearance', 'profile'],
      mobileOffset: 80,
      desktopOffset: 24
    },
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
  const dialog = page.getByRole('dialog', { name: 'Create User' })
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
