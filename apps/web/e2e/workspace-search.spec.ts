import { expect } from '@playwright/test'
import { test } from './test'
import { hitArea } from './touch-target'

test('places search beside the filters of a list, and in the header of any other page', async ({ page, isMobile }) => {
  const search = page.getByRole('button', { name: 'Search workspace', exact: true })
  const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb' }).getByRole('listitem').first()
  await page.goto('/skeleton-contract-test?editor=workspace-search-baseline')
  await expect(breadcrumb).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const originalY = (await breadcrumb.boundingBox())!.y
  await page.goto('/skeleton-contract-test?editor=workspace-search')
  const filters = page.getByRole('button', { name: 'Filter & sort', exact: true })
  const toolbar = page.locator('[data-slot="data-grid-toolbar"]')
  await expect(toolbar.getByRole('button', { name: 'Filter & sort' })).toBeVisible()
  expect((await breadcrumb.boundingBox())!.y).toBeCloseTo(originalY)
  if (isMobile) {
    await expect(search).toBeHidden()
    expect((await hitArea(filters)).height).toBeGreaterThanOrEqual(44)
    await page.goto('/skeleton-contract-test?editor=workspace-search-create')
    await expect(search).toBeHidden()
    return
  }
  const shortcuts = page.locator('[data-workspace-search-slot]').getByRole('button', { name: 'Show shortcuts' })
  await expect(shortcuts).toBeVisible()
  // One search only: the header hides its own where the list has it.
  await expect(search).toHaveCount(1)
  await expect(toolbar.getByRole('button', { name: 'Search workspace' })).toBeVisible()
  const filterBounds = (await filters.boundingBox())!
  const bounds = (await search.boundingBox())!
  expect(filterBounds.y + filterBounds.height / 2).toBeCloseTo(bounds.y + bounds.height / 2)
  expect(filterBounds.x + filterBounds.width).toBeLessThanOrEqual(bounds.x)
  await page.goto('/skeleton-contract-test?editor=workspace-search-create')
  await expect(
    page.locator('[data-workspace-search-slot]').getByRole('button', { name: 'Search workspace' })
  ).toBeVisible()
  await expect(filters).toHaveCount(0)
  await expect(shortcuts).toBeVisible()
  await expect(search).toHaveCount(1)
  const headerBounds = (await search.boundingBox())!
  expect(headerBounds.y).toBeLessThan(bounds.y)
  const surface = (await search.locator('..').boundingBox())!
  expect(surface).toEqual(headerBounds)
  expect(surface.width).toBe(surface.height)
  await page.goto('/skeleton-contract-test?editor=workspace-search-overview')
  const overviewSearch = page.locator('[data-workspace-search-slot]').getByRole('button', { name: 'Search workspace' })
  await expect(overviewSearch).toBeVisible()
  expect((await overviewSearch.boundingBox())!.y).toBe(headerBounds.y)
})

test('keeps header controls at their server-rendered height through hydration', async ({
  browser,
  page,
  isMobile,
  baseURL
}) => {
  test.skip(isMobile, 'Workspace search is in the shortcuts drawer on phones')
  const viewport = { width: 1440, height: 900 }
  await page.setViewportSize(viewport)
  const serverPage = await browser.newPage({ baseURL, viewport, javaScriptEnabled: false })
  try {
    let headerTop: number | undefined
    for (const editor of [
      'workspace-search-overview',
      'workspace-search',
      'workspace-search-policies',
      'workspace-search-device'
    ]) {
      const href = '/skeleton-contract-test?editor=' + editor
      await Promise.all([page.goto(href), serverPage.goto(href)])
      const searchIn = (view: typeof page) =>
        view.getByRole('main').getByRole('button', { name: 'Search workspace', exact: true })
      await expect(page.getByRole('button', { name: 'Show shortcuts', exact: true })).toBeVisible()
      const initial = await searchIn(serverPage).boundingBox()
      expect(initial, editor).toBeTruthy()
      expect((await searchIn(page).boundingBox())!.y, editor).toBe(initial!.y)
      // The machines are a list, which has the search in its own row.
      if (editor === 'workspace-search') continue
      headerTop ??= initial!.y
      expect(initial!.y, editor).toBe(headerTop)
    }
  } finally {
    await serverPage.close()
  }
})

test('keeps the mobile device action reachable with search inside Shortcuts', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'The mobile device view uses bottom navigation')
  await page.goto('/skeleton-contract-test?editor=workspace-search-device')
  const device = page.getByRole('button', { name: 'Device', exact: true })
  await expect(page.getByRole('button', { name: 'Search workspace', exact: true })).toBeHidden()
  const header = page.getByRole('group', { name: 'App workspace view' })
  await expect(header.getByRole('button', { name: 'Device', exact: true })).toHaveCount(0)
  const sections = page.getByRole('navigation', { name: 'App sections' })
  const overview = sections.getByRole('link', { name: 'Overview' })
  const [deviceBox, tabBox] = await Promise.all([device.boundingBox(), overview.boundingBox()])
  expect(deviceBox!.x + deviceBox!.width).toBeLessThanOrEqual(tabBox!.x)
  expect(Math.abs(deviceBox!.y + deviceBox!.height / 2 - tabBox!.y - tabBox!.height / 2)).toBeLessThan(2)
  await sections.evaluate(node => {
    node.scrollLeft = node.scrollWidth
  })
  await expect(device).not.toBeInViewport()
  await sections.evaluate(node => {
    node.scrollLeft = 0
  })
  await expect(device).toBeInViewport()
  await device.tap()
  await page.getByRole('button', { name: 'Back to Overview' }).tap()
  await page.getByRole('button', { name: 'Shortcuts', exact: true }).tap()
  const drawer = page.getByRole('dialog', { name: 'My shortcuts' })
  await expect(drawer.getByRole('combobox', { name: 'Search workspace' })).toBeVisible()
  await expect(drawer.getByText('Saved devices')).toBeVisible()
})

test('keeps the Docker inventory tools clear of refresh, filters, and search', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=workspace-search-containers')
  const toolbar = page.locator('[data-slot="data-grid-toolbar"]')
  const refresh = toolbar.getByRole('button', { name: 'Refresh', exact: true })
  const filters = toolbar.getByRole('button', { name: 'Filters' })
  await expect(filters).toBeVisible()
  await expect(toolbar.getByRole('combobox', { name: 'Docker inventory scope' })).toBeVisible()
  const filtersBox = (await filters.boundingBox())!
  const refreshBox = (await refresh.boundingBox())!
  expect(refreshBox.y).toBeCloseTo(filtersBox.y)
  expect(refreshBox.x - filtersBox.x - filtersBox.width).toBeGreaterThanOrEqual(8)
  await refresh.click({ trial: true })
  // Phones list compact records, which have no columns to choose.
  if (!isMobile) await page.getByRole('table').getByRole('button', { name: 'Toggle columns' }).click({ trial: true })
  await filters.click()
  await expect(page.getByRole('dialog', { name: 'Filter containers' })).toBeVisible()
})

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test(`aligns search and shortcuts while toggling the rail (${reducedMotion})`, async ({ page, isMobile }) => {
    test.skip(isMobile, 'Shortcuts use bottom navigation on phones')
    await page.emulateMedia({ reducedMotion })
    for (const editor of ['workspace-search', 'workspace-search-overview']) {
      await page.goto('/skeleton-contract-test?editor=' + editor)
      const slot = page
        .locator('[data-workspace-search-slot]')
        .filter({ has: page.getByRole('button', { name: 'Search workspace' }) })
      const button = slot.getByRole('button', { name: /^(Show|Hide) shortcuts$/ })
      const search = slot.getByRole('button', { name: 'Search workspace' })
      await expect(button).toHaveAccessibleName('Show shortcuts')
      const measure = () =>
        button.evaluate(node => {
          const toggle = node.getBoundingClientRect()
          const group = node.closest('[data-workspace-search-controls]')!
          const searchButton = group.querySelector('[data-workspace-search-trigger]')!
          const searchBounds = searchButton.getBoundingClientRect()
          const capsule = searchButton.parentElement!.getBoundingClientRect()
          return {
            x: toggle.x,
            y: toggle.y,
            scroll: scrollY,
            gap: toggle.x - capsule.right,
            dy: toggle.y + toggle.height / 2 - searchBounds.y - searchBounds.height / 2
          }
        })
      const before = await measure()
      expect(before.dy).toBeCloseTo(0)
      expect(before.gap).toBeCloseTo(4)
      await button.click()
      await expect(button).toHaveAccessibleName('Hide shortcuts')
      await expect(button).toBeFocused()
      const rail = page.getByRole('complementary', { name: 'My shortcuts' })
      await expect(rail).toBeVisible()
      const primary = page.getByRole('complementary', { name: 'Primary navigation' })
      const main = page.getByRole('main')
      if (reducedMotion === 'reduce') {
        await expect(rail).toHaveCSS('transition-duration', '0s')
        await expect(main).toHaveCSS('transition-property', 'none')
      } else {
        const curve = await primary.evaluate(node => getComputedStyle(node).transitionTimingFunction)
        const primaryToggle = primary.getByRole('button', { name: /^(Expand|Collapse) sidebar$/ })
        const hoverDuration = await primaryToggle.evaluate(node =>
          getComputedStyle(node).transitionDuration.split(',')[1].trim()
        )
        expect(hoverDuration).toBe('0.15s')
        await expect(rail).toHaveCSS('transition-duration', hoverDuration)
        await expect(rail).toHaveCSS('transition-timing-function', curve)
        await expect(main).toHaveCSS('transition-timing-function', curve)
      }
      await rail.evaluate(node => Promise.all(node.getAnimations().map(anim => anim.finished)))
      const expanded = await measure()
      expect(expanded.x).toBeLessThan(before.x - 100)
      expect(expanded.dy).toBeCloseTo(0)
      expect(expanded.gap).toBeCloseTo(4)
      await button.click()
      await expect(button).toHaveAccessibleName('Show shortcuts')
      await expect(button).toBeFocused()
      await expect
        .poll(measure, {
          message: editor + ' roundtrip from ' + JSON.stringify(before) + ' via ' + JSON.stringify(expanded)
        })
        .toEqual(before)
      await expect(rail).toBeHidden()
      await page.reload()
      await expect(button).toHaveAccessibleName('Show shortcuts')
      await button.click()
      await expect(rail.getByText('Saved devices')).toBeVisible()
      await button.click()
      await expect(search).toBeVisible()
    }
  })
}

test('prioritizes current devices and shares the selected query with grid filters', async ({
  page,
  hasTouch
}, testInfo) => {
  const apkIcon = '/api/bff/apks/example/icon'
  await page.route('**' + apkIcon, route =>
    route.fulfill({
      path: 'public/illustrations/package.webp',
      contentType: 'image/webp'
    })
  )
  await page.route('**/api/bff/search?*', route =>
    route.fulfill({
      json: {
        ok: true,
        requestId: 'search-preview',
        data: {
          partial: false,
          items: [
            {
              title: 'Client Scanner',
              detail: 'com.example.scanner',
              href: '/registry/apks/example',
              area: 'APK library',
              artwork: { kind: 'apk', src: apkIcon }
            }
          ]
        }
      }
    })
  )
  await page.goto('/skeleton-contract-test?editor=workspace-search')
  const trigger = page.getByRole('button', { name: 'Search workspace', exact: true })
  if (hasTouch) {
    await expect(trigger).toBeHidden()
    await page.getByRole('button', { name: 'Shortcuts', exact: true }).tap()
  } else {
    await trigger.focus()
    await page.keyboard.press('Meta+k')
  }
  const dialog = page.getByRole('dialog', { name: hasTouch ? 'My shortcuts' : 'Search workspace' })
  const query = dialog.getByRole('combobox', { name: 'Search workspace' })
  if (hasTouch) {
    const saved = dialog.getByText('Saved devices')
    await expect(saved).toBeVisible()
    await query.fill('scanner')
    await expect(saved).toBeHidden()
    await dialog.getByRole('button', { name: 'Clear', exact: true }).tap()
    await expect(saved).toBeVisible()
  } else await expect(query).toBeFocused()
  await query.fill('scanner')
  const local = dialog.getByRole('group', { name: 'In Machines' })
  await expect(local.getByRole('option').first()).toContainText('Warehouse scanner')
  const elsewhere = dialog.getByRole('group', { name: 'Elsewhere in Rebroid' })
  await expect(elsewhere.getByRole('option')).toContainText('Client Scanner')
  await expect(elsewhere).toHaveCSS('border-top-width', '1px')
  const thumbnail = elsewhere.locator('img[alt=""]')
  await expect(thumbnail).toBeVisible()
  await expect.poll(() => thumbnail.evaluate(node => (node as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  await expect(local.getByRole('option').first().locator('[aria-hidden="true"]').first()).toBeVisible()
  expect((await local.boundingBox())!.y).toBeLessThan((await elsewhere.boundingBox())!.y)
  await query.press('ArrowDown')
  await expect(local.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true')
  await page.screenshot({ path: testInfo.outputPath('workspace-search.png'), animations: 'disabled' })
  await dialog.getByRole('button', { name: 'Filter Machines by “scanner”' }).click()
  await expect(dialog).toBeHidden()
  const summary = page.getByRole('group', { name: 'Active filters' })
  await expect(summary).toContainText('scanner')
  const filters = page.getByRole('button', { name: 'Filter & sort (1)' })
  await filters.click()
  const sheet = page.getByRole('dialog').filter({ has: page.getByRole('searchbox') })
  await expect(sheet.getByRole('searchbox')).toHaveValue('scanner')
  await sheet.getByRole('searchbox').fill('stocktake')
  await page.screenshot({ path: testInfo.outputPath('workspace-filters.png'), animations: 'disabled' })
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(sheet).toBeHidden()
  await expect(summary).toContainText('stocktake')
  await page.keyboard.press('Control+k')
  const keyboardSearch = page.getByRole('dialog', { name: 'Search workspace' }).getByRole('combobox')
  await expect(keyboardSearch).toHaveValue('stocktake')
  await keyboardSearch.press('Escape')
  await expect(dialog).toBeHidden()
  await page.getByRole('button', { name: 'Remove Contains text filter' }).click()
  await expect(summary).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('the keyboard shortcut can reopen a dismissing palette and continue the query', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.route('**/api/bff/search?*', route =>
    route.fulfill({ json: { ok: true, requestId: 'reopen', data: { items: [], partial: false } } })
  )
  await page.goto('/skeleton-contract-test?editor=workspace-search')
  await page.keyboard.press('Meta+k')
  const dialog = page.getByRole('dialog', { name: 'Search workspace' })
  const input = dialog.getByRole('combobox')
  await expect(input).toBeFocused()
  await input.fill('scan')
  await dialog.evaluate(async node => {
    await Promise.all(node.getAnimations().map(anim => anim.finished))
    node.addEventListener(
      'transitionrun',
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, cancelable: true })),
      { once: true }
    )
  })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveAttribute('data-open', '')
  await expect(input).toBeFocused()
  await page.keyboard.type('ner')
  await expect(input).toHaveValue('scanner')
  await expect(dialog.getByRole('option').first()).toContainText('Warehouse scanner')
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`search transitions on open and close and stays still while typing (${reducedMotion})`, async ({
    page,
    isMobile
  }) => {
    await page.emulateMedia({ reducedMotion })
    await page.route('**/api/bff/search?*', route =>
      route.fulfill({ json: { ok: true, requestId: 'motion', data: { items: [], partial: false } } })
    )
    await page.goto('/skeleton-contract-test?editor=workspace-search')
    const opener = page.getByRole('button', { name: isMobile ? 'Shortcuts' : 'Search workspace', exact: true })
    const transitions = await page.evaluateHandle(() => {
      const events: { phase: string; duration: string }[] = []
      document.addEventListener('transitionrun', event => {
        const node = event.target
        if (!(node instanceof HTMLElement) || node.getAttribute('role') !== 'dialog') return
        events.push({
          phase: node.hasAttribute('data-ending-style') ? 'close' : 'open',
          duration: getComputedStyle(node).transitionDuration.split(',')[0]
        })
      })
      return events
    })
    await opener.click()
    const dialog = page.getByRole('dialog', { name: isMobile ? 'My shortcuts' : 'Search workspace' })
    const query = dialog.getByRole('combobox', { name: 'Search workspace' })
    await expect(query).toBeVisible()
    if (reducedMotion === 'reduce') {
      await expect(dialog).toHaveCSS('transition-property', 'none')
    } else {
      await expect
        .poll(() => transitions.jsonValue())
        .toContainEqual({ phase: 'open', duration: isMobile ? '0.16s' : '0.15s' })
    }
    await dialog.evaluate(async node => {
      await Promise.all(node.getAnimations().map(anim => anim.finished))
    })
    const before = (await query.boundingBox())!
    await query.fill('scanner')
    await expect(dialog.getByRole('option').first()).toContainText('Warehouse scanner')
    expect((await query.boundingBox())!.y).toBeCloseTo(before.y)
    expect(
      await dialog.evaluate(node =>
        node
          .getAnimations({ subtree: true })
          .filter(anim => anim.playState === 'running')
          .map(anim => anim.id)
      )
    ).toEqual([])

    await query.press('Escape')
    await expect(dialog).toHaveCount(0)
    const events = await transitions.jsonValue()
    if (reducedMotion === 'reduce') expect(events).toEqual([])
    else expect(events).toContainEqual({ phase: 'close', duration: isMobile ? '0.12s' : '0.1s' })
    await expect(opener).toBeFocused()
  })
}
