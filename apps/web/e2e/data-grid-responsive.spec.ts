import { expect, type Locator } from '@playwright/test'
import { test } from './test'
import { startSelecting } from './touch-selection'

/** A heading with a picture and two lines is taller than the line that the state stands on. */
const pictureOffset = 4

const expectAligned = async (heading: Locator, accessory: Locator, tolerance = 1) => {
  await expect
    .poll(async () => {
      const [headingBox, accessoryBox] = await Promise.all([heading.boundingBox(), accessory.boundingBox()])
      if (!headingBox || !accessoryBox) return Infinity
      const headingCenter = headingBox.y + headingBox.height / 2
      const accessoryCenter = accessoryBox.y + accessoryBox.height / 2
      return Math.abs(headingCenter - accessoryCenter)
    })
    .toBeLessThanOrEqual(tolerance)
}

test('audit and app activity align event rows and controls without horizontal scrolling', async ({ page }) => {
  for (const [width, fixture, event, outcome] of [
    [390, 'activity', 'Update trigger', 'Success'],
    [390, 'app-resource&view=activity', 'Start application', 'Failure'],
    [320, 'app-resource&view=activity', 'Start application', 'Failure']
  ] as const) {
    await page.setViewportSize({ width, height: 960 })
    await page.goto(`/skeleton-contract-test?editor=${fixture}`)
    const table = page.getByRole('table')
    const trigger = page.getByRole('button', { name: `Inspect ${event}`, exact: true })
    const row = table.getByRole('row').filter({ has: trigger })
    await expect(trigger).toBeVisible()
    const badge = row.getByText(outcome, { exact: true }).filter({ visible: true })
    await expectAligned(trigger, badge)
    await expect(row.locator('time:visible')).toHaveCount(1)
    await expect(table.getByRole('button', { name: 'Time', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Toggle columns' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Export CSV' })).toBeVisible()
    if (fixture.startsWith('app-resource')) {
      const [search, refresh, exportButton] = await Promise.all([
        page.getByRole('button', { name: 'Filters', exact: true }).boundingBox(),
        page.getByRole('button', { name: 'Refresh', exact: true }).boundingBox(),
        page.getByRole('link', { name: 'Export CSV' }).boundingBox()
      ])
      expect(refresh).toMatchObject({ y: search!.y, width: 36, height: search!.height })
      expect(exportButton).toMatchObject({ y: search!.y, width: refresh!.width, height: refresh!.height })
    }
    expect(await table.locator('..').evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0)
    await trigger.click()
    await expect(page.getByRole('dialog', { name: event, exact: true })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(trigger).toBeFocused()
  }
})

test('mobile inventory and workflow lists keep the primary record in view', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 960 })
  for (const [fixture, heading] of [
    ['users-list', 'User'],
    ['groups-list', 'Group'],
    ['triggers', 'Name'],
    ['run-history', 'Run'],
    ['active-workflow-runs', 'Workflow run'],
    ['display-sessions', 'Device and user'],
    ['ai-list', 'Provider'],
    ['ai-models', 'Model'],
    ['policies', 'Application']
  ]) {
    await page.goto(`/skeleton-contract-test?editor=${fixture}`)
    const table = page
      .getByRole('table')
      .filter({ has: page.getByRole('columnheader', { name: new RegExp(`^${heading}\\b`) }) })
    await expect(table).toBeVisible()
    expect(await table.locator('..').evaluate(node => node.scrollWidth - node.clientWidth), fixture).toBe(0)
  }
})

test('compact record headings align with status chips and row actions', async ({ page }) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    for (const [fixture, name, status, hasMenu] of [
      ['workflows', 'Daily inventory check', 'Failed', true],
      ['active-workflow-runs', 'Inventory scan', 'Queued', false],
      ['ai-list', 'Local model server', 'Enabled', true],
      ['policies', 'Inventory worker', 'On next start', true]
    ] as const) {
      await page.goto(`/skeleton-contract-test?editor=${fixture}`)
      const heading = page.getByRole('link', { name })
      const row = page.getByRole('table').getByRole('row').filter({ has: heading })
      await expectAligned(heading, row.getByText(status, { exact: true }))
      if (fixture === 'ai-list') {
        const [nameBox, idBox, modelsBox] = await Promise.all([
          heading.boundingBox(),
          row.getByText('local-models', { exact: true }).boundingBox(),
          row.getByText('2 configured', { exact: true }).boundingBox()
        ])
        expect(nameBox!.x).toBeCloseTo(modelsBox!.x)
        expect(idBox!.x).toBeCloseTo(modelsBox!.x)
      }
      if (hasMenu) {
        const menu = row.getByRole('button', { name: 'Open row actions' })
        await expectAligned(heading, menu)
        expect(await menu.boundingBox()).toMatchObject({ width: 44, height: 44 })
      }
    }

    await page.goto('/skeleton-contract-test?editor=triggers')
    const trigger = page.getByRole('button', { name: 'Morning inventory', exact: true })
    const triggerRow = page.getByRole('row').filter({ has: trigger })
    await expectAligned(trigger, triggerRow.getByRole('switch'))
    await expectAligned(trigger, triggerRow.getByRole('button', { name: 'Open row actions' }))

    await page.goto('/skeleton-contract-test?editor=users-list')
    const user = page.getByRole('link', { name: /Ada Lovelace/ })
    const userRow = page.getByRole('row').filter({ has: user })
    await expectAligned(user, userRow.getByText('Active', { exact: true }), pictureOffset)
    await expectAligned(user, userRow.getByRole('button', { name: 'Open row actions' }), pictureOffset)

    await page.goto('/skeleton-contract-test?editor=ai-models')
    const title = page.getByRole('button', { name: 'Device controller', exact: true })
    const model = page.getByRole('row').filter({ has: title })
    await expectAligned(title, model.getByRole('switch'))
    await expectAligned(title, model.getByRole('button', { name: 'Open row actions' }))
    const checkHealth = model.getByRole('button', { name: 'Check AI provider health' })
    await expectAligned(model.getByText('Unknown', { exact: true }), checkHealth)
    expect(await checkHealth.boundingBox()).toMatchObject({ width: 44, height: 44 })
  }
})

test('settings grids reflow inside a narrow pane on a desktop viewport', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  for (const [editor, wideColumn] of [
    ['scheduler', 'Next run'],
    ['services-all', 'Connection']
  ]) {
    await page.goto(`/skeleton-contract-test?editor=${editor}`)
    const table = page.getByRole('table')
    const header = table.getByRole('columnheader', { name: new RegExp(`^${wideColumn}`) })
    await expect(header).toBeVisible()
    const frame = table.locator('../..')
    await frame.evaluate(node => {
      node.style.inlineSize = '320px'
    })
    await expect(header).toHaveCount(0)
    expect(await table.locator('..').evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0)

    if (editor === 'features') {
      const display = table.getByRole('row').filter({ hasText: 'Virtual displays' })
      await expectAligned(
        display.getByText('Virtual displays', { exact: true }),
        display.getByRole('switch', { name: 'Enable Virtual displays' })
      )
      await expect(display.getByText('Sync failed', { exact: true })).toBeVisible()
      await expect(display.getByRole('link', { name: 'View sessions' })).toHaveAttribute(
        'href',
        '/admin/android/display'
      )
      await expect(table.getByRole('switch', { name: 'Enable OCR perception' })).toBeDisabled()
    } else if (editor === 'scheduler') {
      const task = table.getByRole('row').filter({ hasText: 'Weekend image cleanup' })
      const name = task.getByRole('button', { name: 'Weekend image cleanup', exact: true })
      await expectAligned(name, task.getByRole('switch', { name: 'Enable Weekend image cleanup' }))
      await expect(task.getByText('Every Sunday')).toBeVisible()
      const menu = task.getByRole('button', { name: 'Open row actions' })
      await expectAligned(name, menu)
      await expect.poll(() => menu.boundingBox()).toMatchObject({ width: 44, height: 44 })
      await task.getByRole('button', { name: 'View failed run for Weekend image cleanup' }).click()
      await expect(page.getByRole('dialog').getByRole('heading', { name: 'Last run failed' })).toBeVisible()
      await page.keyboard.press('Escape')
    } else {
      const firewall = table.getByRole('row', { name: 'View details for Firewall agent' })
      const service = firewall.getByRole('link', { name: 'Firewall agent', exact: true })
      const status = firewall.getByText('Offline', { exact: true })
      await expectAligned(service, status, pictureOffset)
      await expect(service).toHaveAttribute('href', '/admin/networking/firewall')
      await expect(service.locator('svg')).toHaveCount(0)
      const note = firewall.getByText('Firewall agent could not be reached.', { exact: true }).filter({ visible: true })
      await expect(note).toBeVisible()
      // The narrow row says what is wrong, or else what the service does, and leaves the rest to its page.
      await expect(
        firewall
          .getByText('Network access policy enforcement. It covers virtual devices only, not virtual machines.', {
            exact: true
          })
          .filter({ visible: true })
      ).toHaveCount(0)
      await expect(firewall.getByText(/ms timeout/)).toBeHidden()
      await expect(
        table.getByRole('row', { name: 'View details for Docker' }).getByText(/Managed by deployment/)
      ).toBeVisible()
      const [noteBox, titleBox, statusBox] = await Promise.all([
        note.boundingBox(),
        firewall.locator('[data-compact-slot="title"] > div').first().boundingBox(),
        status.boundingBox()
      ])
      expect(noteBox!.x).toBe(titleBox!.x)
      expect(noteBox!.y).toBeGreaterThan(statusBox!.y + statusBox!.height)
      await expect(firewall.getByRole('link', { name: 'View details' })).toHaveCount(0)
    }

    await frame.evaluate(node => {
      node.style.removeProperty('inline-size')
    })
    await expect(header).toBeVisible()
  }
})

test('Workflows shows compact rows on phones and full columns on desktop', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 850 })
  await page.goto('/skeleton-contract-test?editor=workflows')

  const table = page.getByRole('table')
  const row = table.getByRole('row').filter({ has: page.getByRole('link', { name: 'Daily inventory check' }) })
  await expect(row.getByText('0 steps').filter({ visible: true })).toBeInViewport()
  await expect(row.getByText('Failed', { exact: true }).filter({ visible: true })).toBeInViewport()
  await startSelecting(page)
  await expect(row.getByRole('checkbox')).toBeInViewport()
  await expect(row.getByRole('button', { name: 'Open row actions' })).toBeInViewport()
  await expect(row.getByRole('link', { name: 'View failure' })).toBeInViewport()
  await expect(table.getByRole('columnheader', { name: 'Scheduled targets' })).toHaveCount(0)
  const selectPage = table.getByRole('checkbox', { name: 'Select current page' })
  await expectAligned(table.getByRole('button', { name: 'Last run', exact: true }), selectPage)
  expect((await selectPage.boundingBox())!.x).toBe((await row.getByRole('checkbox').boundingBox())!.x)
  expect(await table.locator('..').evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0)
  await expect(page.getByText('1 workflow', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Next page' })).toHaveCount(0)

  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(table.getByRole('columnheader', { name: 'Scheduled targets' })).toBeVisible()
  await expect(table.getByRole('columnheader', { name: 'Run status' })).toBeVisible()
  const resize = table.getByRole('separator', { name: 'Resize Workflow column' })
  // The column starts with its share of the width that the table has left over, and Enter gives it back.
  const width = Number(await resize.getAttribute('aria-valuenow'))
  await resize.focus()
  await resize.press('Shift+ArrowLeft')
  await expect(resize).toHaveAttribute('aria-valuenow', String(width - 32))
  await resize.press('ArrowRight')
  await expect(resize).toHaveAttribute('aria-valuenow', String(width - 24))
  await resize.press('Enter')
  // Sharing the width rounds each column down, so a few pixels may be left for this one.
  await expect.poll(async () => Math.abs(Number(await resize.getAttribute('aria-valuenow')) - width)).toBeLessThan(10)
  await expect(resize).toBeFocused()
})

test('wide audit tables keep the column chooser in the visible header while scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 850 })
  await page.goto('/skeleton-contract-test?editor=activity')

  const table = page.getByRole('table')
  const scroll = table.locator('..')
  const frame = scroll.locator('..')
  const columns = table.locator('thead').getByRole('button', { name: 'Toggle columns' })
  await expect(columns).toBeInViewport()
  await expect(frame).toHaveAttribute('data-scroll-end', 'true')
  await expect(frame).not.toHaveAttribute('data-scroll-start')
  await scroll.evaluate(node => {
    node.scrollLeft = node.scrollWidth
  })
  await expect(frame).toHaveAttribute('data-scroll-start', 'true')
  await expect(frame).not.toHaveAttribute('data-scroll-end')

  await expect(columns).toBeInViewport()
  await columns.click()
  const target = page.getByRole('menuitemcheckbox', { name: 'Target' })
  await expect(target).toBeChecked()
  await target.click()
  await expect(target).not.toBeChecked()
  await target.press('Space')
  await expect(target).toBeChecked()
  await target.click()
  await page.keyboard.press('Escape')
  await expect(columns).toBeFocused()
  await expect(table.getByRole('columnheader', { name: /^Target/ })).toHaveCount(0)
})

test('Docker keeps the column chooser in the grid header at every viewport size', async ({ page, isMobile }) => {
  await page.goto('/skeleton-contract-test?editor=containers-large')
  const filters = page.getByRole('button', { name: 'Filters' })
  const header = page.getByRole('table').locator('thead')
  const columns = header.getByRole('button', { name: 'Toggle columns' })
  const scope = page.getByRole('combobox', { name: 'Docker inventory scope' })
  const refresh = page.getByRole('button', { name: 'Refresh', exact: true })
  const icons = [
    filters.locator('svg'),
    columns.locator('svg'),
    scope.locator('svg'),
    refresh.locator('[data-active="true"] svg')
  ]
  for (const width of isMobile ? [390] : [1440, 768]) {
    await page.setViewportSize({ width, height: 900 })
    const target = '36px'
    // Phones show compact record rows with no columns to choose.
    for (const control of [filters, scope, refresh]) await expect(control).toHaveCSS('height', target)
    await expect(refresh).toHaveCSS('width', target)
    for (const icon of isMobile ? icons.filter((_, index) => index !== 1) : icons) {
      await expect(icon).toHaveCSS('width', '16px')
      await expect(icon).toHaveCSS('height', '16px')
    }
    if (isMobile) {
      await expect(columns).toHaveCount(0)
      continue
    }
    // Inside the header row the chooser is smaller than the page's own controls.
    await expect(columns).toHaveCSS('width', '28px')
    await expect(columns).toHaveCSS('height', '28px')
    await expect(columns).toBeInViewport()
    await expectAligned(header, columns)
    if (width === 1440) {
      for (const icon of [scope, refresh]) await expectAligned(filters, icon)
    }
  }
})

test('grid rows stay in place when a touch page becomes interactive', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Only touch grids have the Select strip.')
  const scriptChunks = '**/_next/static/**/*.js'
  for (const width of [412, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const row = page.locator('tbody tr:has(> td)').first()
    await page.route(scriptChunks, route => route.abort())
    await page.goto('/skeleton-contract-test?editor=scheduler', { waitUntil: 'load' })
    await expect(row).toBeVisible()
    // The narrow list has no checkboxes until selecting starts, and must not show any while it loads.
    if (width === 412) await expect(page.getByRole('checkbox')).toHaveCount(0)
    const served = (await row.boundingBox())!
    await page.unroute(scriptChunks)
    await page.goto('/skeleton-contract-test?editor=scheduler')
    // The button waits for the browser to know the pointer.
    await page.locator('[data-slot="data-grid-touch-selection"] button:enabled').waitFor({ state: 'attached' })
    expect((await row.boundingBox())!.y).toBe(served.y)
  }
})
