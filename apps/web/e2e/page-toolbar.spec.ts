import { expect, test } from '@playwright/test'
import { filterGrid } from './filter-grid'
import { startSelecting, stopSelecting } from './touch-selection'
import { hitArea } from './touch-target'

for (const width of [320, 390, 768, 1440]) {
  test(`breadcrumb position is consistent across page headers at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const editors = [
      'general',
      'general-loading',
      'runtime',
      'runtime-loading',
      'runtime-unavailable',
      'security',
      'services',
      'services-loading',
      'service-docker',
      'container-loading',
      'image-loading',
      'network-loading',
      'display-sessions',
      'service-ocr',
      'policies',
      'features',
      'activity',
      'user',
      'group-loading',
      'scheduler',
      'workflows',
      'triggers',
      'active-workflow-runs',
      'failed-run',
      'ai-connection',
      'console-defaults',
      'app'
    ]
    if (width >= 1024) editors.push('device-inventory', 'app-resource', 'app-resource-loading')

    const { inset, controlHeight } = await page.evaluate(viewportWidth => {
      const styles = getComputedStyle(document.documentElement)
      const rootFontSize = Number.parseFloat(styles.fontSize)
      const touch = matchMedia('(pointer: coarse)').matches
      const compact = viewportWidth < 1024
      let topInset = compact ? 0.25 : 0.5
      if (viewportWidth < 640) topInset = 0.75
      return {
        inset: topInset * rootFontSize,
        controlHeight: touch || compact ? 44 : 2.25 * rootFontSize
      }
    }, width)
    const breadcrumbCenter = inset + controlHeight / 2
    for (const editor of editors) {
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb' })
      const firstCrumb = breadcrumb.getByRole('listitem').first()
      await expect(firstCrumb).toBeVisible()
      const position = await firstCrumb.evaluate(crumb => {
        const header = crumb.closest('header, .app-device-layout')!.getBoundingClientRect()
        const { x, y, height } = crumb.getBoundingClientRect()
        return { x: x - header.x, center: y + height / 2 - header.y }
      })
      expect(position.x, editor).toBeCloseTo(width < 640 ? 16 : 24)
      expect(position.center, editor).toBeCloseTo(breadcrumbCenter)
      if (width === 1440 && editor === 'services') {
        const search = (await page.getByRole('button', { name: 'Filters' }).boundingBox())!
        const trail = (await firstCrumb.boundingBox())!
        expect(search.y + search.height / 2).toBeCloseTo(trail.y + trail.height / 2)
      }
    }
  })
}

test('Refresh has its own circular surface across standalone and grid headers', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const backgrounds = new Set<string>()
    for (const editor of ['activity', 'services', 'workflows', 'device-inventory-outage']) {
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      const refresh = page.getByRole('button', { name: /^Refresh(?: devices| workflows)?$/ })
      await expect(refresh).toBeVisible()
      const surface = await refresh.evaluate(button => {
        const bounds = button.getBoundingClientRect()
        const background = getComputedStyle(button).backgroundColor
        let grouped = false
        for (let parent = button.parentElement; parent && parent.tagName !== 'MAIN'; parent = parent.parentElement) {
          if (
            getComputedStyle(parent).backgroundColor === background &&
            parent.querySelectorAll('button,a').length > 1
          ) {
            grouped = true
            break
          }
        }
        return { width: bounds.width, height: bounds.height, background, grouped }
      })
      expect(surface.width, editor).toBe(surface.height)
      expect(surface.background, editor).not.toBe('rgba(0, 0, 0, 0)')
      expect(surface.grouped, editor).toBe(false)
      backgrounds.add(surface.background)
    }
    expect(backgrounds.size).toBe(1)
  }
})

test('General page titles stay aligned with and without actions, including while loading', async ({ page }) => {
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=general')
    const title =
      width < 640
        ? page.getByRole('navigation', { name: 'breadcrumb' })
        : page.getByRole('heading', { level: 1, name: /^(Android defaults|General)$/ })
    const baseline = (await title.boundingBox())!
    for (const editor of ['general-loading', 'runtime', 'runtime-loading', 'runtime-unavailable']) {
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      const current = (await title.boundingBox())!
      expect(current.x, `${editor} at ${width}px`).toBe(baseline.x)
      expect(current.y, `${editor} at ${width}px`).toBe(baseline.y)
    }
  }
})

test('phone settings show the title once with Save in the breadcrumb row', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const [editor, title, saveLabel] of [
      ['runtime', 'Android defaults'],
      ['runtime-loading', 'Android defaults'],
      ['general', 'General'],
      ['security', 'Security'],
      ['features', 'Feature management'],
      ['activity', 'Audit log'],
      ['console-defaults', 'Viewer defaults'],
      ['ai-connection', 'Local model server', 'Save'],
      ['ai-models-loading&view=connection', 'AI provider', 'Save'],
      ['group', 'Operators', 'Save Group'],
      ['group-loading', 'Group', 'Save Group']
    ]) {
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      const crumb = page.getByRole('navigation', { name: 'breadcrumb' })
      const heading = page.getByRole('heading', { level: 1, name: title, exact: true })
      await expect(crumb.locator('[aria-current="page"]')).toHaveText(title)
      await expect(heading.locator('..')).toHaveCSS('position', 'absolute')
      if (saveLabel) {
        const save = page.getByRole('button', { name: saveLabel, exact: true })
        const [breadcrumbBounds, saveBounds] = await Promise.all([crumb.boundingBox(), save.boundingBox()])
        expect(saveBounds!.y + saveBounds!.height / 2, editor).toBeCloseTo(
          breadcrumbBounds!.y + breadcrumbBounds!.height / 2
        )
        expect(saveBounds!.x + saveBounds!.width, editor).toBeCloseTo(width - 16)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth), editor).toBe(width)
    }
  }

  await page.goto('/skeleton-contract-test?editor=runtime')
  const registry = page.getByRole('textbox', { name: 'Image registry' })
  const saveBar = page.getByRole('region', { name: 'Unsaved changes' })
  const discard = saveBar.getByRole('button', { name: 'Discard' })
  const save = saveBar.getByRole('button', { name: 'Save changes' })
  const savedRegistry = 'registry.internal.example:5000'
  await expect(saveBar).toHaveCount(0)
  await registry.fill(savedRegistry)
  await expect(save).toBeEnabled()
  await save.click()
  await expect(saveBar).toHaveCount(0)
  await registry.fill('discard.internal.example:5000')
  await discard.click()
  await expect(registry).toHaveValue(savedRegistry)
  await expect(saveBar).toHaveCount(0)
})

test('mobile breadcrumbs fit on one line and keep all linked ancestors reachable', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'breadcrumb' })
  const home = nav.getByRole('link', { name: 'Home' })
  const current = nav.locator('[aria-current="page"]')
  const earlier = nav.getByRole('button', { name: 'Earlier pages' })

  for (const width of [320, 412, 768]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=console-shell')
    await expect(home).toHaveAttribute('href', '/devices')
    const icon = (await home.locator('.tabler-icon-home').boundingBox())!
    const separator = (await nav.locator('.tabler-icon-chevron-right').first().boundingBox())!
    expect(separator.x - icon.x - icon.width).toBeCloseTo(width < 640 ? 6 : 10)
    expect((await home.boundingBox())!.width).toBeGreaterThanOrEqual(44)
    await expect(nav.getByText('Docker', { exact: true })).toBeHidden()
    await earlier.click()
    await expect(page.getByRole('menuitem', { name: 'Containers' })).toHaveAttribute('href', '/runtime/containers')
    await page.keyboard.press('Escape')
    await expect(current).toHaveCSS('text-overflow', 'ellipsis')
    expect(await current.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true)
    await expect(nav.getByRole('list')).toHaveCSS('height', '44px')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)

    await page.goto('/skeleton-contract-test?editor=run-history')
    await expect(nav.getByText('Automations', { exact: true })).toBeHidden()
    await expect(nav.getByRole('link', { name: 'Daily inventory check' })).toHaveAttribute(
      'href',
      '/automations/preview-workflow'
    )
    await expect(current).toHaveText('Run history')
    expect(await current.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
    await expect(nav.getByRole('list')).toHaveCSS('height', '44px')
    if (width === 320) {
      await earlier.press('ArrowDown')
      const menu = page.getByRole('menu', { name: 'Earlier pages' })
      const workflows = menu.getByRole('menuitem', { name: 'Workflows' })
      await expect(workflows).toHaveAttribute('href', '/automations')
      await expect(workflows).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(menu).toBeHidden()
      await expect(earlier).toBeFocused()
    } else {
      await expect(nav.getByRole('link', { name: 'Workflows' })).toHaveAttribute('href', '/automations')
      await expect(earlier).toHaveCount(0)
    }
  }

  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(home).toHaveCount(0)
  await expect(earlier).toHaveCount(0)
  await expect(nav.getByText('Automations', { exact: true })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Workflows' })).toHaveAttribute('href', '/automations')

  await page.setViewportSize({ width: 320, height: 900 })
  await page.goto('/skeleton-contract-test?editor=failed-run')
  await expect(nav.getByRole('link', { name: 'Run history' })).toHaveAttribute(
    'href',
    '/automations/preview-workflow/traces'
  )
  await earlier.click()
  const items = page.getByRole('menu', { name: 'Earlier pages' }).getByRole('menuitem')
  await expect(items).toHaveText(['Workflows', 'Daily inventory check'])
  await expect(items.nth(1)).toHaveAttribute('href', '/automations/preview-workflow')
})

test('the trail expands with the available toolbar space and preserves the current label', async ({ page }) => {
  const workflowName = 'open-zappka-from-app-gallery-and-reconcile-daily-inventory-records'
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto(`/skeleton-contract-test?editor=run-history&workflowName=${workflowName}`)

  const nav = page.getByRole('navigation', { name: 'breadcrumb' })
  const current = nav.locator('[aria-current="page"]')
  const workflow = nav.getByRole('link', { name: workflowName })
  const workflows = nav.getByRole('link', { name: 'Workflows' })
  const earlier = nav.getByRole('button', { name: 'Earlier pages' })
  const filters = page.getByRole('button', { name: 'Filters' })
  const fits = (node: HTMLElement) => node.scrollWidth <= node.clientWidth

  await expect(earlier).toBeVisible()
  await expect(workflow).toBeVisible()
  expect(await workflow.locator('span').evaluate(fits)).toBe(false)
  expect(await current.evaluate(fits)).toBe(true)

  await page.setViewportSize({ width: 920, height: 900 })
  await expect(workflows).toBeVisible()
  await expect(earlier).toHaveCount(0)
  expect(await workflow.locator('span').evaluate(fits)).toBe(true)

  const position = await current.boundingBox()
  await filters.focus()
  await expect(workflows).toBeVisible()
  await expect(earlier).toHaveCount(0)
  expect(await current.boundingBox()).toEqual(position)
})

test('breadcrumbs end at the resource on tabbed pages', async ({ page }) => {
  const variants = [
    ['ai-models', 'Local model server', 'AI', 'AI provider navigation', 'Models'],
    ['ai-connection', 'Local model server', 'AI', 'AI provider navigation', 'Connection'],
    ['ai-models-loading', 'AI provider', 'AI', 'AI provider navigation', 'Models'],
    ['ai-models-loading&view=connection', 'AI provider', 'AI', 'AI provider navigation', 'Connection'],
    ['builder-gapps-idle', 'Image builder', 'Images', 'Image builder', 'Google Play builder'],
    ['builder-custom-idle', 'Image builder', 'Images', 'Image builder', 'Custom builder']
  ]

  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    for (const [editor, resource, parent, navigation, activeTab] of variants) {
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      await page.waitForFunction(() => (history.state as { __NA?: boolean } | null)?.__NA === true)
      await page.evaluate(async () => {
        await document.fonts.ready
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      })
      const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb' })
      const switcher = page.getByRole('navigation', { name: navigation, exact: true })
      await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(resource)
      await expect(switcher.locator('[aria-current="page"]')).toHaveText(activeTab)
      const parentLink = breadcrumb.getByRole('link', { name: parent, exact: true })
      const overflow = breadcrumb.getByRole('button', { name: 'Earlier pages' })
      await expect(async () => {
        if (await parentLink.isVisible()) return
        const menuItem = page.getByRole('menuitem', { name: parent, exact: true })
        if (!(await menuItem.isVisible())) await overflow.click({ timeout: 1_000 })
        await expect(menuItem).toBeVisible({ timeout: 1_000 })
      }).toPass({ timeout: 5_000 })
    }
  }
})

test('app Home and the device and workflow navigation controls align with the mobile breadcrumb gutter', async ({
  page
}) => {
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/skeleton-contract-test?editor=general')
    const firstCrumb = page.getByRole('navigation', { name: 'breadcrumb' }).getByRole('listitem').first()
    const { x, y, height } = (await firstCrumb.boundingBox())!
    const breadcrumbCenter = y + height / 2

    await page.goto('/skeleton-contract-test?editor=docked-viewer')
    const appHome = page.getByRole('link', { name: 'Home' })
    const back = page.getByRole('button', { name: 'Back to Overview' })
    for (const control of [appHome, back]) {
      if (control === back) await page.getByRole('button', { name: 'Device', exact: true }).click()
      const arrow = (await control.locator('svg').boundingBox())!
      expect(arrow.x).toBeCloseTo(x)
      expect(arrow.y + arrow.height / 2).toBeCloseTo(breadcrumbCenter)
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }

    for (const editor of ['workflow', 'workflow-loading', 'workflow-create', 'workflow-create-loading']) {
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      const control = page.getByRole('navigation', { name: 'breadcrumb' }).getByRole('link', { name: 'Home' })
      const arrow = (await control.locator('svg').boundingBox())!
      expect(arrow.x, editor).toBeCloseTo(x)
      expect(arrow.y + arrow.height / 2, editor).toBeCloseTo(breadcrumbCenter)
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44)
    }
  }
})

test('loading the next grid page keeps the applied text filter visible', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const [editor, param] of [
    ['workflows-loading', 'q'],
    ['triggers-loading', 'q'],
    ['activity-loading', 'search']
  ]) {
    await page.goto(`/skeleton-contract-test?editor=${editor}&${param}=inventory&page=2`)
    await expect(page.getByRole('group', { name: 'Active filters' })).toContainText('inventory')
    await expect(page.getByRole('button', { name: /^Filters/ })).toBeDisabled()
  }
})

test('removing a text filter restores the services list', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=services')
  const orchestrator = page.getByRole('link', { name: 'Orchestrator', exact: true })
  await expect(orchestrator).toBeVisible()
  await filterGrid(page, 'unlisted service')
  await expect(orchestrator).toBeHidden()
  await page.getByRole('button', { name: 'Remove Contains text filter' }).click()
  await expect(orchestrator).toBeVisible()
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`inventory toolbar reveals only on selection mode changes (${reducedMotion})`, async ({ page, isMobile }) => {
    await page.emulateMedia({ reducedMotion })
    await page.goto('/skeleton-contract-test?editor=scheduler')
    const toolbar = page.locator('[data-slot="data-grid-toolbar"]')
    const active = toolbar.locator(':scope > div').filter({ has: page.getByRole('button', { name: /^Filters/ }) })
    await expect(active).toHaveCSS('animation-name', 'none')
    const rows = page.getByRole('table').locator('tbody').getByRole('checkbox')
    const first = rows.nth(0)
    const second = rows.nth(1)
    await startSelecting(page)
    await first.check()
    const bulk = page.getByRole('group', { name: 'Selection actions' })
    await expect(bulk).toContainText('1 selected')
    // On phones the bar takes over the navigation and only its content slides in.
    const entering = isMobile ? bulk.locator(':scope > *').first() : bulk
    let duration = isMobile ? '0.26s' : '0.18s'
    if (reducedMotion === 'reduce') duration = '0s'
    await expect(entering).toHaveCSS('animation-duration', duration)
    await expect(toolbar.getByRole('button', { name: /^Filters/ })).toBeVisible()
    await bulk.evaluate(node => Promise.all(node.getAnimations({ subtree: true }).map(animation => animation.finished)))
    await second.check()
    await expect(bulk).toContainText('2 selected')
    expect(
      await bulk.evaluate(
        node => node.getAnimations({ subtree: true }).filter(animation => animation instanceof CSSAnimation).length
      )
    ).toBe(0)
    await first.uncheck()
    await second.uncheck()
    await expect(bulk).not.toContainText('selected')
    await expect(second).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  })
}

test('schedule filters stay in the header and selection actions stay next to the grid', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=triggers')

  const filters = page.getByRole('button', { name: 'Filters', exact: true })
  const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb' })
  const table = page.getByRole('table')
  const gridTop = (await table.boundingBox())!.y

  expect((await filters.boundingBox())!.y).toBeLessThan((await breadcrumb.boundingBox())!.y + 10)
  await filters.click()
  const sheet = page.getByRole('dialog', { name: 'Filters' })
  await expect(sheet.getByRole('searchbox', { name: 'Search schedules' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(filters).toBeFocused()

  await startSelecting(page)
  await page.getByRole('checkbox', { name: 'Select current page' }).check()
  await expect(filters).toBeVisible()
  await expect(page.getByText('1 selected', { exact: true })).toBeVisible()
  expect((await table.boundingBox())!.y).toBe(gridTop)
  await page.getByRole('checkbox', { name: 'Select current page' }).uncheck()
  await stopSelecting(page)

  await page.setViewportSize({ width: 390, height: 900 })
  // A mouse needs no 44px target; touch screens extend the 36px pill.
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches))
    expect((await hitArea(filters)).height).toBeGreaterThanOrEqual(44)
  else expect((await filters.boundingBox())!.height).toBe(36)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('list headers share the breadcrumb row on phones and wrap actions together', async ({ page }) => {
  for (const [editor, title, actionLabel, settingsLabel] of [
    ['workflows', 'Workflows', 'New workflow', 'Workflow options'],
    ['triggers', 'Schedules', 'New schedule'],
    ['users-list', 'Users', 'New user', 'Password policy'],
    ['groups-list', 'Groups', 'New group'],
    ['scheduler', 'Maintenance tasks', 'New task'],
    ['services', 'System health', 'Refresh']
  ]) {
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      const layouts = []
      for (const loading of [false, true]) {
        await page.goto(`/skeleton-contract-test?editor=${editor}${loading ? '-loading' : ''}`)
        const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb' })
        await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(title)
        const heading = page.getByRole('heading', { name: title, exact: true, level: 1 })
        await expect(heading).toHaveCount(1)
        const titleBox = (await heading.boundingBox())!
        const nav = (await breadcrumb.boundingBox())!
        const primaryAction =
          loading || editor !== 'workflows'
            ? page.getByRole('button', { name: actionLabel, exact: true })
            : page.getByRole('link', { name: actionLabel, exact: true }).first()
        await expect(primaryAction).toBeVisible()
        if (loading) await expect(primaryAction).toBeDisabled()
        const action = (await primaryAction.boundingBox())!

        if (width < 640) {
          expect(titleBox.width).toBeLessThanOrEqual(1)
          if (editor === 'workflows' || editor === 'triggers') {
            expect(action.y).toBeGreaterThanOrEqual(nav.y + nav.height)
          } else {
            expect(action.y + action.height / 2, editor).toBeCloseTo(nav.y + nav.height / 2)
            expect(action.x, editor).toBeGreaterThanOrEqual(nav.x + nav.width)
          }
          if (settingsLabel) {
            const settings = page.getByRole('button', { name: settingsLabel, exact: true })
            const settingsBox = (await settings.boundingBox())!
            expect(settingsBox.y).toBe(action.y)
            expect(settingsBox.x + settingsBox.width).toBeLessThan(action.x)
            if (loading) await expect(settings).toBeDisabled()
          }
          layouts.push({ nav, action })
        } else {
          expect(titleBox.width).toBeGreaterThan(1)
          if (editor === 'services') {
            expect(action.y).toBeLessThan(titleBox.y)
          } else {
            expect(action.y).toBeGreaterThan(nav.y + nav.height)
          }
        }
      }
      if (width < 640) expect(layouts[1]).toEqual(layouts[0])
    }
  }
})

test('settings actions switch between a mobile cog and a desktop label', async ({ page }) => {
  for (const [editor, label, dialogName] of [
    ['users-list', 'Password policy', 'Password policy'],
    ['service-route-loading&service=docker', 'Edit limits']
  ]) {
    await page.setViewportSize({ width: 390, height: 900 })
    await page.goto(`/skeleton-contract-test?editor=${editor}`)
    const action = page.getByRole('button', { name: label, exact: true })
    const text = action.getByText(label, { exact: true })
    const cog = action.locator('.tabler-icon-settings')
    await expect(cog).toBeVisible()
    await expect(text).toBeHidden()
    await expect(action).toHaveCSS('width', '36px')
    await expect(action).toHaveCSS('height', '36px')
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches))
      expect((await hitArea(action)).height).toBeGreaterThanOrEqual(44)
    if (dialogName) {
      await action.press('Enter')
      const dialog = page.getByRole('dialog', { name: dialogName })
      await expect(dialog).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
      await expect(action).toBeFocused()
    } else {
      await expect(action).toBeDisabled()
    }

    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(cog).toBeHidden()
    await expect(text).toBeVisible()
  }
})

test('list pages keep text filtering in their filter sheet', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const [editor, label] of [
    ['workflows', 'Search workflows'],
    ['apk-library-empty', 'Search APKs'],
    ['workflow-webhooks-empty', 'Search webhooks'],
    ['device-inventory', 'Search by device name, APK, or package'],
    ['triggers', 'Search schedules'],
    ['run-history', 'Search runs, targets, or errors'],
    ['run-history-loading', 'Search runs, targets, or errors'],
    ['activity', 'Search actor, action, resource, or details'],
    ['ai-list', 'Search AI providers'],
    ['scheduler', 'Search scheduled tasks'],
    ['users-list', 'Search users'],
    ['app-resource&view=activity', 'Search actor, action, resource, or details']
  ]) {
    await page.goto(`/skeleton-contract-test?editor=${editor}`)
    await expect(page.getByRole('searchbox', { name: label })).toHaveCount(0)
    const filters = page.getByRole('button', { name: /^Filters?( |$)/ }).first()
    if (editor.endsWith('-loading')) {
      await expect(filters).toBeDisabled()
      continue
    }
    await filters.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('searchbox', { name: label })).toBeVisible()
    await dialog.getByRole('button', { name: 'Done' }).click()
  }
})

test('Firewall filters and the current sync action stay with Network policies', async ({ page }, testInfo) => {
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=workspace-search-policies')

    const policies = page.getByRole('region', { name: 'Network policies' })
    const filters = policies.getByRole('button', { name: /^Filters/ })
    await expect(filters).toBeVisible()
    await expect(page.locator('[data-filter-host] button')).toHaveCount(0)
    await expect(policies.getByRole('group', { name: 'Selection actions' })).toHaveCount(0)
    const syncAll = policies.getByRole('button', { name: 'Sync all rules' })
    await expect(syncAll).toBeVisible()
    const table = policies.getByRole('table')
    expect((await filters.boundingBox())!.y).toBeLessThan((await table.boundingBox())!.y)
    await filters.click()
    const dialog = page.getByRole('dialog', { name: 'Filters' })
    await dialog.getByRole('combobox', { name: 'Outbound access' }).click()
    await page.getByRole('option', { name: 'Approved destinations only' }).click()
    await dialog.getByRole('searchbox', { name: 'Search policies' }).fill('Inventory')
    await dialog.getByRole('button', { name: 'Done' }).press('Enter')
    await expect(dialog).toHaveCount(0)
    const summary = policies.getByRole('group', { name: 'Active filters' })
    await expect(
      summary.getByRole('button', { name: 'Remove Access filter, Approved destinations only' })
    ).toBeVisible()
    await expect(filters).toHaveAccessibleName('Filters (2)')
    expect(await policies.evaluate(section => section.getBoundingClientRect().right)).toBeLessThanOrEqual(width)
    await policies.screenshot({
      animations: 'disabled',
      scale: 'css',
      path: testInfo.outputPath(`policies-${width}.png`)
    })
    await summary.getByRole('button', { name: 'Clear all' }).click()
    await expect(filters).toBeFocused()
    const selectAll = policies.getByRole('checkbox', { name: 'Select all matching rows' })
    await startSelecting(page, policies)
    await selectAll.check()
    await expect(syncAll).toHaveCount(0)
    await expect(policies.getByRole('button', { name: 'Sync 1 selected' })).toBeVisible()
    await selectAll.uncheck()
    await stopSelecting(page, policies)
    await expect(syncAll).toBeVisible()
  }
})

test('both sidebar toggles share the toolbar height and panel insets', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=apps-shortcuts-saved')
  const search = page.getByRole('button', { name: /^Filters?( |$)/ }).first()
  await expect(search).toBeVisible()
  const tool = (await search.boundingBox())!
  // Touch screens give header rows a taller hit target; buttons sit centred in it.
  const row = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('div'))
    probe.style.height = 'var(--page-header-control-size)'
    const height = probe.getBoundingClientRect().height
    probe.remove()
    return height
  })
  const rowInset = (Math.max(row, tool.height) - tool.height) / 2
  for (const [region, toggle] of [
    ['Primary navigation', /^(Collapse|Expand) sidebar$/],
    ['My shortcuts', /^(Hide|Show) shortcuts$/]
  ] as const) {
    const panel = page.getByRole('complementary', { name: region })
    const button = panel.getByRole('button', { name: toggle })
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    for (const expanded of [true, false]) {
      await expect(button).toHaveAttribute('aria-expanded', String(expanded))
      const box = (await button.boundingBox())!
      const rail = (await panel.boundingBox())!
      expect(box.y - rail.y, `${region} toggle inset`).toBe(8 + rowInset)
      expect(box.y).toBe(tool.y)
      expect(box.width).toBe(tool.height)
      expect(box.height).toBe(tool.height)
      if (expanded || region === 'My shortcuts')
        expect(rail.x + rail.width - box.x - box.width).toBeGreaterThanOrEqual(8)
      await expect(button.locator('svg')).toHaveCSS('width', '16px')
      await button.click()
    }
  }
})

test('workflow options opens retention and returns focus to the menu button', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=workflows')
  const options = page.getByRole('button', { name: 'Workflow options' })
  await options.press('Enter')
  await page.getByRole('menuitem', { name: 'Run history retention' }).press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Workflow run history retention' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(options).toBeFocused()
})
