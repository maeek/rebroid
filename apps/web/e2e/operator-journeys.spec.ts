import { expect, test } from '@playwright/test'
import { viewerPlacementCookie } from '../src/shared/model/settings/viewer-placement'
import { filterGrid } from './filter-grid'
import { rowAction } from './row-action'
import { startSelecting, stopSelecting } from './touch-selection'

test('long app names ellipsize without shifting Start or the configuration menu', async ({ page }) => {
  const path = '/skeleton-contract-test?editor=app-resource'
  const name = 'Żappka with a long name and an unbroken ' + 'identifier'.repeat(8)
  const heading = page.getByRole('heading', { level: 1 })
  const expectEllipsis = async () => {
    await expect(heading).toHaveText(name)
    await expect(heading).toHaveCSS('text-overflow', 'ellipsis')
    await expect(heading).toHaveCSS('white-space', 'nowrap')
    expect(await heading.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
    const status = heading.locator('..').getByText('Error', { exact: true })
    await expect(status).toBeVisible()
    const title = (await heading.boundingBox())!
    const label = (await status.boundingBox())!
    expect(label.y).toBe(title.y + title.height)
    expect(label.x).toBe(title.x)
  }

  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto(path)
    const start = page.getByRole('button', { name: 'Start', exact: true })
    const startPosition = await start.boundingBox()
    expect(startPosition).not.toBeNull()
    await page.goto(`${path}&app-name=${encodeURIComponent(name)}`)
    await expectEllipsis()
    expect(await start.boundingBox()).toEqual(startPosition)

    await page.goto(`${path}&view=configuration`)
    const menu = page.getByRole('button', { name: 'Device actions' })
    const menuPosition = await menu.boundingBox()
    expect(menuPosition).not.toBeNull()
    await page.goto(`${path}&view=configuration&app-name=${encodeURIComponent(name)}`)
    await expectEllipsis()
    expect(await menu.boundingBox()).toEqual(menuPosition)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})

test('users separate account status from explicit access actions', async ({ page }) => {
  for (const width of [390, 768, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=users-list')
    await expect(page.getByRole('heading', { name: 'Existing Users' })).toHaveCount(0)
    const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: /Ada Lovelace/ }) })
    await expect(row.getByText('Active', { exact: true })).toBeVisible()
    await expect(row.getByRole('button', { name: 'Active', exact: true })).toHaveCount(0)
    const actions = row.getByRole('button', { name: 'Open row actions' })
    await actions.click()
    const disable = rowAction(page, 'Disable user…')
    await expect(disable).toBeVisible()
    await disable.click()
    const dialog = page.getByRole('dialog', { name: 'Disable Ada Lovelace?' })
    await expect(dialog).toContainText('signs users out and prevents new sign-ins')
    await expect(dialog.getByRole('button', { name: 'Disable user', exact: true })).toBeVisible()
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({
        path: `/tmp/rebroid-user-access-${width}-${theme}-${test.info().project.name}.png`,
        animations: 'disabled'
      })
    }
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(actions).toBeFocused()
    await expect(row.getByText('Active', { exact: true })).toBeVisible()
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      await page.screenshot({
        path: `/tmp/rebroid-users-grid-${width}-${theme}-${test.info().project.name}.png`,
        animations: 'disabled'
      })
    }
    const disabledRow = page.getByRole('row').filter({ has: page.getByRole('link', { name: /Grace Hopper/ }) })
    await disabledRow.getByRole('button', { name: 'Open row actions' }).click()
    await expect(rowAction(page, 'Enable user')).toBeVisible()
    await page.keyboard.press('Escape')
  }
})

for (const width of [390, 1440]) {
  test(`app failure investigation stays readable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=app-resource')
    await expect(page.getByRole('heading', { name: 'Inventory worker', exact: true })).toBeVisible()
    await expect(page.getByText('Could not start the app in time').first()).toBeVisible()
    await expect(page.getByText('Error details').first()).toBeVisible()
    await expect(page.getByText('Runtime update pending')).toBeVisible()
    await expect(
      page.getByRole('navigation', { name: 'App sections' }).getByRole('link', { name: 'Diagnostics', exact: true })
    ).toHaveAttribute('href', '/machines/android/preview-app/diagnostics')
    await expect(page.getByRole('link', { name: 'Open viewer' })).toHaveCount(0)
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      await page.screenshot({
        path: `/tmp/rebroid-operator-app-${test.info().project.name}-${width}-${theme}.png`,
        animations: 'disabled'
      })
      await expect(page.getByRole('heading', { name: 'Inventory worker', exact: true })).toBeVisible()
      await expect(page).toHaveURL(/editor=app-resource/)
    }
    await page.goto('/skeleton-contract-test?editor=app-resource&view=diagnostics')
    await expect(page.getByRole('heading', { name: 'Application logs' })).toBeVisible()
    await expect(
      page.getByRole('navigation', { name: 'App sections' }).getByRole('link', { name: 'Diagnostics', exact: true })
    ).toHaveAttribute('aria-current', 'page')
  })
}

test('external verification accepts pasted codes and native keyboard edits in one field', async ({ page, context }) => {
  const attachmentId = '00000000-0000-4000-8000-000000000008'
  const submissions: string[] = []
  await page.route('**/api/bff/devices/external/*', route => {
    const body = route.request().postDataJSON() as { action: string; code?: string }
    const ready = body.action === 'verify' && body.code !== undefined
    if (ready && body.code !== undefined) submissions.push(body.code)
    return route.fulfill({
      json: {
        ok: true,
        requestId: 'fixture',
        data: {
          id: '00000000-0000-4000-8000-000000000002',
          name: 'Lab phone',
          transport: 'tcp',
          connection: {
            state: ready ? 'ready' : 'awaiting_verification',
            attemptId: 'fixture',
            attachmentId: ready ? attachmentId : null
          }
        }
      }
    })
  })
  await page.goto('/skeleton-contract-test?editor=external-connect-check')
  await page.getByRole('button', { name: 'Connect', exact: true }).click()
  const input = page.getByRole('textbox', { name: 'Verification code' })
  await expect(page.getByText('Notification sent.')).toBeVisible()
  await input.focus()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.evaluate(() => navigator.clipboard.writeText('001 23'))
  await input.press('ControlOrMeta+v')
  await expect(input).toHaveValue('00123')
  await input.press('ArrowLeft')
  await input.press('Backspace')
  await expect(input).toHaveValue('0013')
  expect(submissions).toEqual([])
  await input.press('Shift+ArrowLeft')
  await input.press('7')
  await input.press('ArrowRight')
  await input.press('8')
  await expect(input).toHaveValue('00738')
  await input.press('9')
  await expect(page.getByText('Lab phone is connected')).toBeVisible()
  expect(submissions).toEqual(['007389'])
  await expect(page.getByRole('list', { name: 'Device setup progress' })).toHaveCount(0)
})

test('connected device actions are visible in the notice and header', async ({ page }) => {
  const request = Promise.withResolvers<void>()
  let disconnects = 0
  await page.route('**/api/bff/devices/external/*', async route => {
    const body: unknown = route.request().postDataJSON()
    if (!body || typeof body !== 'object' || !('action' in body) || body.action !== 'disconnect') return route.abort()
    disconnects++
    await request.promise
    await route.fulfill({ json: { ok: true, requestId: 'fixture', data: {} } })
  })
  await page.goto('/skeleton-contract-test?editor=external-device-workspace&view=connection')
  const setup = page.getByRole('region', { name: 'Device connection setup' })
  await expect(setup.getByRole('button', { name: 'Check connection' })).toBeVisible()
  await expect(setup.getByRole('button', { name: 'Disconnect' })).toBeVisible()
  const header = page.locator('.app-device-layout').getByRole('button', { name: 'Disconnect', exact: true })
  await expect(header).toHaveCount(2)
  await header.first().click()
  try {
    await expect.poll(() => disconnects).toBe(1)
    await expect(setup.getByRole('button', { name: 'Disconnecting…' })).toBeDisabled()
  } finally {
    request.resolve()
  }
})

test('workflow rows keep the latest run and failure action on one line', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=workflows')

  const table = page.getByRole('table')
  const row = table.getByRole('row').filter({ hasText: 'Daily inventory check' })
  await expect(table.getByRole('columnheader', { name: 'Run status' })).toBeVisible()
  await expect(row.getByRole('cell', { name: 'Failed', exact: true })).toBeVisible()
  const failure = row.getByRole('link', { name: 'View failure' })
  const timestamp = row.locator('time')
  await expect(failure).toHaveAttribute('href', '/automations/workflows/preview-workflow/runs/preview-run')
  const date = (await timestamp.boundingBox())!
  const link = (await failure.boundingBox())!
  expect(link.x).toBeGreaterThan(date.x + date.width)
  expect(Math.abs(link.y + link.height / 2 - date.y - date.height / 2)).toBeLessThan(2)
  expect((await row.boundingBox())!.height).toBeLessThanOrEqual(62)

  await page.setViewportSize({ width: 390, height: 800 })
  await failure.scrollIntoViewIfNeeded()
  await expect(failure).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('failed execution has a full-page trace with a summary panel, steps, and events', async ({ page }) => {
  await page.route('**/api/bff/automations/runs/**/events*', route =>
    route.fulfill({ json: { ok: true, requestId: 'preview', data: { events: [], nextAfter: null } } })
  )
  await page.goto('/skeleton-contract-test?editor=failed-run')
  await expect(page.getByRole('heading', { level: 1, name: /Daily inventory check/ })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Inventory worker' })).toHaveAttribute(
    'href',
    '/machines/android/preview-app/workflows?run=preview-run'
  )
  const summary = page.getByRole('region', { name: 'Run summary' })
  await expect(summary).toContainText('preview-authorization-request')
  await expect(page.getByText('Failed step 1 · Launch app')).toBeVisible()
  await page.getByRole('button', { name: 'View failed step' }).click()
  const failedStep = page.getByRole('row').filter({ hasText: 'Launch app' })
  await expect(failedStep).toBeFocused()
  await expect(failedStep.getByText('Android boot timed out.')).toBeVisible()
  await expect(failedStep.getByText('android.launchPackage', { exact: true })).toBeHidden()
  await failedStep.getByText('Step identifiers').click()
  await expect(failedStep.getByText('android.launchPackage', { exact: true })).toBeVisible()
  await expect(failedStep.getByRole('button', { name: 'Copy Step ID' })).toBeAttached()
  await page.getByRole('tab', { name: 'Events' }).click()
  await expect(page.getByText('No recorded events')).toBeVisible()
  await page.getByRole('tab', { name: 'Summary' }).click()
  await page.screenshot({ path: `/tmp/rebroid-failed-run-${test.info().project.name}.png`, animations: 'disabled' })
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('the app workflow summary leads with the failed action and keeps the ID in the run summary', async ({ page }) => {
  await page.route('**/api/bff/devices/preview-app/workflow-runs?*', route =>
    route.fulfill({
      json: {
        ok: true,
        requestId: 'preview',
        data: {
          items: [
            {
              id: 'preview-run',
              automationName: 'Daily inventory check',
              status: 'success',
              trigger: 'manual',
              createdAt: '2026-11-07T10:00:00Z'
            }
          ],
          total: 1,
          pageSize: 25
        }
      }
    })
  )
  await page.route('**/api/bff/devices/preview-app/workflow-runs/preview-run', route =>
    route.fulfill({
      json: {
        ok: true,
        requestId: 'preview',
        data: {
          id: 'preview-run',
          automationId: 'preview-workflow',
          automationName: 'Daily inventory check',
          status: 'failed',
          trigger: 'manual',
          createdAt: '2026-11-07T10:00:00Z',
          startedAt: '2026-11-07T10:00:00Z',
          completedAt: '2026-11-07T10:01:00Z',
          error: 'Target app did not finish starting.',
          stepResults: [
            { stepId: 'launch', uses: 'android.launchPackage', status: 'failed', error: 'Android boot timed out.' }
          ]
        }
      }
    })
  )
  await page.goto('/skeleton-contract-test?editor=app-resource&view=workflows&run=preview-run')
  const back = page.getByRole('button', { name: 'Run history' })
  const section = page.getByRole('heading', { name: 'Daily inventory check' })
  await expect(back).toBeVisible()
  await expect(section).toBeVisible()
  expect((await back.boundingBox())!.x).toBeGreaterThanOrEqual((await section.boundingBox())!.x)
  await expect(page.getByText('Failed at step 1', { exact: true })).toBeVisible()
  await expect(page.getByText('Launch app failed', { exact: true })).toBeVisible()
  await expect(page.getByText('Android boot timed out.')).toBeVisible()
  const steps = page.getByRole('list', { name: 'Steps' })
  await expect(steps.getByText('· launch', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy run ID' })).toBeAttached()
  await back.click()
  const status = page.getByText('Completed', { exact: true })
  await expect(status).toBeVisible()
  expect(
    await status.evaluate(node => {
      const cell = node.closest('td')!
      const content = cell.firstElementChild!
      return content.scrollWidth <= content.clientWidth
    })
  ).toBe(true)
})

for (const view of ['overview', 'activity', 'diagnostics']) {
  test(`device fills the available height beside ${view}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 2048, height: 1184 })
    await page.context().addCookies([{ name: viewerPlacementCookie, value: 'right', url: baseURL }])
    await page.goto(`/skeleton-contract-test?editor=app-resource&view=${view}`)
    const pane = page.getByRole('complementary', { name: 'Android device' })
    await expect(pane).toBeVisible()
    const frame = pane.locator('[data-viewer-frame]')
    const box = await frame.boundingBox()
    expect(box!.height).toBeGreaterThan(1020)
    expect(box!.y + box!.height).toBeLessThanOrEqual(1184)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({ path: `/tmp/rebroid-device-${view}-${test.info().project.name}.png` })
  })
}

test('log source fits its selected label', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=app-resource&view=diagnostics')
  const select = page.getByRole('combobox', { name: 'Log source' })
  await expect(select).toContainText('Orchestrator events')
  const label = select.locator('[data-slot="select-value"]')
  expect(await label.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true)
})

test('app activity reuses the audit grid with scoped export and event inspection', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/skeleton-contract-test?editor=app-resource&view=activity')
  const activity = page.getByRole('region', { name: 'App activity', exact: true })
  await expect(activity).toBeVisible()
  await expect(activity.getByRole('heading', { name: 'App activity', exact: true })).toHaveCount(0)
  await activity.getByRole('button', { name: 'Filters' }).click()
  const filters = page.getByRole('dialog')
  await expect(filters.getByPlaceholder('Search activity')).toBeVisible()
  await filters.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('columnheader', { name: /Event/ })).toBeVisible()
  const row = page.getByRole('row').filter({ hasText: 'Start application' })
  await expect(row).toContainText('Operator')
  const href = await page.getByRole('link', { name: 'Export CSV' }).getAttribute('href')
  const exported = new URL(href!, 'http://localhost')
  expect(exported.searchParams.get('resourceId')).toBe('preview-app')
  expect(exported.searchParams.get('resourceType')).toBe('device')
  await expect(page.getByRole('button', { name: 'Activity actions' })).toHaveCount(0)
  await row.click({ button: 'right' })
  await rowAction(page, 'Details').click()
  // The device pane leaves too little width to dock the inspector, so the details open as a dialog.
  const details = page.getByRole('dialog')
  await expect(details.getByRole('heading', { name: 'Start application' })).toBeVisible()
  await expect(details.getByRole('region', { name: 'Recorded data' })).toContainText('Android boot timed out')
  await details.getByRole('button', { name: 'Close event details' }).click()
  await expect(details).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  await expect(page.getByRole('complementary', { name: 'Android device' })).toBeVisible()
})

test('diagnostics groups readable details before the logs', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/skeleton-contract-test?editor=app-resource&view=diagnostics')
  const details = page.getByRole('region', { name: 'Device', exact: true })
  await expect(page.getByRole('region', { name: 'Container', exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Network', exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Failure', exact: true })).toHaveCount(0)
  const copyAppId = details.getByRole('button', { name: 'Copy App ID' })
  await expect(copyAppId).toBeVisible()
  await copyAppId.focus()
  await expect(copyAppId).toBeFocused()
  const label = await details.locator('dt').filter({ hasText: 'App ID' }).locator('span').first().boundingBox()
  const copyBox = await copyAppId.boundingBox()
  expect(copyBox!.x - (label!.x + label!.width)).toBeLessThanOrEqual(8)
  const logs = page.getByRole('heading', { name: 'Application logs' })
  const network = page.getByRole('region', { name: 'Network', exact: true })
  expect((await logs.boundingBox())!.y).toBeGreaterThan((await network.boundingBox())!.y)
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.screenshot({
    path: `/tmp/rebroid-diagnostics-${test.info().project.name}.png`,
    fullPage: true,
    animations: 'disabled'
  })
})

test('log viewport keeps its height when changing source and showing unavailable output', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/skeleton-contract-test?editor=app-resource&view=diagnostics')
  const logs = page.getByRole('region', { name: 'Application logs' })
  const output = logs.locator('pre')
  const before = await output.boundingBox()
  expect(before!.height).toBeGreaterThanOrEqual(320)
  await logs.getByRole('combobox', { name: 'Log source' }).click()
  await page.getByRole('option', { name: 'ADB logcat' }).click()
  await logs.getByRole('button', { name: 'Refresh', exact: true }).click()
  expect((await output.boundingBox())!.height).toBe(before!.height)
  await logs.getByRole('combobox', { name: 'Log source' }).click()
  await page.getByRole('option', { name: 'Orchestrator events' }).click()
  expect((await output.boundingBox())!.height).toBe(before!.height)
})

test('resource navigation stays flat and streaming controls open beside the viewer', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=app-resource')
  const navigation = page.getByRole('navigation', { name: 'App sections' })
  await expect(navigation.getByRole('link', { name: 'Configuration' })).toHaveAttribute(
    'href',
    '/machines/android/preview-app/configuration'
  )
  await expect(navigation.getByRole('link', { name: 'AI agent' })).toHaveAttribute(
    'href',
    '/machines/android/preview-app/ai-agent'
  )
  await expect(navigation.getByRole('link', { name: 'Diagnostics' })).toBeVisible()
  await expect(page.getByRole('tablist', { name: 'Runtime tools' })).toHaveCount(0)
  const device = page.getByRole('button', { name: 'Device', exact: true })
  if (await device.isVisible()) await device.click()
  const settings = page
    .getByRole('complementary', { name: 'Android device' })
    .getByRole('button', { name: 'Streaming settings' })
  await settings.click()
  await expect(page.getByRole('dialog')).toContainText('Viewer quality, transport, and audio')
  await page.screenshot({ path: `/tmp/rebroid-shared-sheet-${test.info().project.name}.png`, animations: 'disabled' })
  await page.keyboard.press('Escape')
  await expect(settings).toBeFocused()
})

test('active workflow runs lists queued and running executions with their trace links', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=active-workflow-runs')
  await expect(page.getByRole('heading', { name: 'Active runs', exact: true })).toBeVisible()
  const table = page.getByRole('table')
  await expect(table.getByRole('link', { name: 'Inventory scan' })).toHaveAttribute(
    'href',
    '/automations/workflows/workflow-1/runs/run-queued'
  )
  await expect(table.getByRole('row').filter({ hasText: 'Inventory scan' })).toContainText('Queued')
  await expect(table.getByRole('row').filter({ hasText: 'Order sync' })).toContainText('Running')
  await filterGrid(page, 'Order sync')
  await expect(table.getByRole('link', { name: 'Order sync' })).toBeVisible()
  await expect(table.getByRole('link', { name: 'Inventory scan' })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
})

test('scheduler matches shared panels and keeps task interactions stable', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  for (const width of [390, 768, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=scheduler')
    await expect(page.getByRole('heading', { name: 'Maintenance tasks', exact: true })).toBeVisible()
    const table = page.getByRole('table')
    const rowHeights = await table
      .locator('tbody tr:has(> td)')
      .evaluateAll(rows => rows.map(row => row.getBoundingClientRect().height))
    if (width >= 768) expect(Math.max(...rowHeights) - Math.min(...rowHeights)).toBeLessThanOrEqual(1)
    await startSelecting(page)
    const before = await table.boundingBox()
    await page.getByRole('checkbox', { name: 'Select all matching rows' }).check()
    await expect(page.getByText('5 selected', { exact: true })).toBeVisible()
    expect((await table.boundingBox())!.y).toBe(before!.y)
    await page.getByRole('checkbox', { name: 'Select all matching rows' }).uncheck()
    await stopSelecting(page)
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({ path: `/tmp/rebroid-scheduler-${width}-${theme}-${test.info().project.name}.png` })
    }
    await page.getByRole('button', { name: 'Clean orphaned APK files', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('heading', { name: 'Edit scheduled task' })).toBeVisible()
    await expect(dialog.getByLabel('Name', { exact: false })).toBeDisabled()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/skeleton-contract-test?editor=scheduler-loading')
  const loadingHeader = await page.locator('header').first().boundingBox()
  await expect(page.getByRole('button', { name: 'New task', exact: true })).toBeDisabled()
  await page.goto('/skeleton-contract-test?editor=scheduler')
  expect(await page.locator('header').first().boundingBox()).toEqual(loadingHeader)
  // The failed-run notice only exists once results load, so the grid starts below it.
  const failed = page.getByRole('alert').filter({ hasText: '1 task failed on its last run' })
  const notice = (await failed.boundingBox())!
  expect((await page.getByRole('table').boundingBox())!.y).toBeGreaterThan(notice.y + notice.height)
  const pausedRow = page.getByRole('row').filter({ hasText: 'Full Docker cleanup' })
  await expect(pausedRow.getByText('Paused', { exact: true })).toHaveCount(0)
  await expect(pausedRow.getByText('Full cleanup', { exact: true })).toHaveCount(0)
  await expect(pausedRow.getByLabel('No scheduled run')).toHaveText('—')
  await expect(pausedRow.getByText('Day 1 of each month')).toBeVisible()
  const failure = page.getByRole('button', { name: 'View failed run for Weekend image cleanup' })
  await failure.click()
  const runDetails = page.getByRole('dialog')
  await expect(runDetails.getByRole('heading', { name: 'Last run failed' })).toBeVisible()
  await expect(runDetails).toContainText('Check the service connection before retrying.')
  await page.keyboard.press('Escape')
  await expect(failure).toBeFocused()
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  const filters = page.getByRole('dialog')
  await filters.getByRole('combobox', { name: 'State', exact: true }).click()
  await page.getByRole('option', { name: 'Paused', exact: true }).click()
  await filters.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Clean orphaned APK files', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Weekend image cleanup', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Remove State filter' }).click()
  await expect(page.getByRole('button', { name: 'Clean orphaned APK files', exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('services keep navigation actions readable and unclipped', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  for (const editor of ['services', 'services-all']) {
    for (const width of [390, 768, 1440, 2048]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      await expect(page.getByRole('heading', { name: 'Health', exact: true })).toBeVisible()
      const connection = page.getByRole('columnheader', { name: /^Connection/ })
      if (width === 390) await expect(connection).toHaveCount(0)
      else await expect(connection).toBeVisible()
      await expect(page.getByRole('columnheader', { name: 'Timeout', exact: true })).toHaveCount(0)
      await expect(page.getByRole('columnheader', { name: 'Settings', exact: true })).toHaveCount(0)
      const link = page.getByRole('row', { name: 'View details for Display service' }).getByRole('link', {
        name: width === 390 ? 'Display service' : 'View details',
        exact: true
      })
      await link.scrollIntoViewIfNeeded()
      await expect(link).toHaveAttribute('href', '/admin/android/display')
      expect(
        await link.evaluate(node => {
          const cell = node.closest('td')!.getBoundingClientRect()
          const rect = node.getBoundingClientRect()
          return rect.left >= cell.left && rect.right <= cell.right && node.scrollWidth <= node.clientWidth
        })
      ).toBe(true)
      await link.focus()
      await expect(link).toBeFocused()
      await expect(page.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
      for (const theme of ['light', 'dark', 'oled']) {
        await page.evaluate(value => {
          document.documentElement.className = value
        }, theme)
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
        await page.screenshot({
          path: `/tmp/rebroid-${editor}-${width}-${theme}-${test.info().project.name}.png`,
          animations: 'disabled'
        })
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  for (const editor of ['services', 'services-all']) {
    await page.goto(`/skeleton-contract-test?editor=${editor}-loading`)
    const loadingY = (await page.getByRole('table').boundingBox())!.y
    await expect(page.getByRole('button', { name: 'Filters' })).toBeDisabled()
    await page.goto(`/skeleton-contract-test?editor=${editor}`)
    expect((await page.getByRole('table').boundingBox())!.y).toBe(loadingY)
  }
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=service-ocr')
    await expect(page.getByRole('heading', { name: 'OCR', level: 1 })).toBeVisible()
    await expect(page.locator('header').getByRole('status')).toHaveText('Healthy')
    await expect(page.getByText('OCR sidecar is reachable.')).toHaveCount(0)
    const connection = page.getByRole('region', { name: 'Connection' })
    await expect(connection.getByLabel('Endpoint', { exact: true })).toBeVisible()
    await expect(connection.getByLabel('Timeout', { exact: true })).toBeVisible()
    const settings = page.getByRole('region', { name: 'Text recognition' })
    await expect(settings.getByLabel('Max image size', { exact: true })).toBeVisible()
    await expect(settings.getByLabel('Min confidence', { exact: true })).toBeVisible()
    await expect(settings.getByLabel('Language', { exact: true })).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    await page.screenshot({
      path: `/tmp/rebroid-ocr-service-${width}-${test.info().project.name}.png`,
      animations: 'disabled'
    })
  }
  expect(errors).toEqual([])
})

test('grid hover and selection keep the same rounded row shape', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  for (const editor of ['services', 'scheduler']) {
    await page.goto(`/skeleton-contract-test?editor=${editor}`)
    // Category headings group some grids; the hover shape belongs to the data rows.
    const row = page.locator('tbody tr:has(> td)').first()
    if (editor === 'scheduler') {
      // A sticky header's cells draw the separator line, so it also shows under the pinned header.
      await expect(page.locator('thead tr')).toHaveCSS('border-bottom-width', '0px')
      await expect(page.locator('thead th').first()).not.toHaveCSS('box-shadow', 'none')
    } else {
      await expect(page.locator('thead tr')).toHaveCSS('border-bottom-width', '1px')
    }
    await expect(row).toHaveCSS('border-bottom-width', '0px')
    // On touch the grid swaps its rows once it knows the pointer, which is when Select appears.
    if (isMobile && editor === 'scheduler')
      await expect(page.getByRole('button', { name: 'Select', exact: true })).toBeVisible()
    const before = await row.boundingBox()
    expect(before).not.toBeNull()
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      await row.hover()
      const shape = await row.evaluate(node => getComputedStyle(node).clipPath)
      expect(shape).toMatch(/^inset\(0px round /)
      expect(await row.boundingBox()).toEqual(before)
      await page.screenshot({
        path: `/tmp/rebroid-grid-hover-${editor}-${theme}-${test.info().project.name}.png`,
        animations: 'disabled'
      })
    }
    if (editor === 'scheduler') {
      const hoverShape = await row.evaluate(node => getComputedStyle(node).clipPath)
      await startSelecting(page)
      await row.getByRole('checkbox', { name: 'Select row', exact: true }).click()
      await page.mouse.move(0, 0)
      await expect(row).toHaveAttribute('data-state', 'selected')
      expect(await row.evaluate(node => getComputedStyle(node).clipPath)).toBe(hoverShape)
      expect(await row.boundingBox()).toEqual(before)
    } else {
      await page.mouse.move(0, 0)
      await row.focus()
      await expect(row).toBeFocused()
      expect(await row.evaluate(node => getComputedStyle(node).clipPath)).not.toBe('none')
      await filterGrid(page, 'nonexistent service')
      await expect(page.getByRole('heading', { name: 'No matching results' })).toBeVisible()
      await expect(page.getByRole('table').locator('..')).toHaveCSS('border-bottom-width', '0px')
      await expect(page.locator('thead tr')).toHaveCSS('border-bottom-width', '1px')
    }
  }
})

test('task dialog keeps its field groups flat and aligned', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=scheduler')
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    const newTask = page.getByRole('button', { name: 'New task', exact: true })
    await newTask.click()
    const dialog = page.getByRole('dialog', { name: 'New scheduled task' })
    const details = dialog.getByRole('region', { name: 'Task details' })
    const name = dialog.getByLabel('Name', { exact: false })
    await expect(name).toBeFocused()
    await expect(details).toHaveAttribute('data-surface', 'plain')
    expect(await details.evaluate(node => getComputedStyle(node).paddingLeft)).toBe('0px')
    await expect(dialog.getByRole('combobox', { name: 'Frequency', exact: true })).toBeVisible()
    await expect(dialog.getByLabel('Time', { exact: true })).toBeVisible()
    const [nameBounds, frequencyBounds, timeBounds] = await dialog.locator('form').evaluate(form => {
      const time = form.querySelector('input[type="time"]')!
      const frequency = time.closest('fieldset')!.querySelector('[role="combobox"]')!
      return [form.querySelector('#scheduled-task-name')!, frequency, time].map(control => {
        const bounds = control.getBoundingClientRect()
        return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
      })
    })
    expect(Math.abs(nameBounds.x - frequencyBounds.x)).toBeLessThanOrEqual(1)
    if (width >= 640) {
      expect(Math.abs(frequencyBounds.y - timeBounds.y)).toBeLessThanOrEqual(1)
      expect(Math.abs(frequencyBounds.width - timeBounds.width)).toBeLessThanOrEqual(1)
    } else {
      expect(Math.abs(frequencyBounds.x - timeBounds.x)).toBeLessThanOrEqual(1)
      expect(timeBounds.y).toBeGreaterThan(frequencyBounds.y + frequencyBounds.height)
    }
    await name.fill('Nightly cleanup')
    await expect(dialog.getByRole('button', { name: 'Create task', exact: true })).toBeEnabled()
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await details.evaluate(node => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
      expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0)
      await page.screenshot({
        path: `/tmp/rebroid-task-dialog-${width}-${theme}-${test.info().project.name}.png`,
        animations: 'disabled'
      })
    }
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(newTask).toBeFocused()
  }
})

test('services hides disabled entries and Features groups its switches by area', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  for (const width of [390, 768, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=services')
    await expect(page.getByRole('navigation', { name: 'Services sections' })).toHaveCount(0)
    await expect(page.getByRole('row', { name: /OCR perception|Firewall agent/ })).toHaveCount(0)
    await expect(page.getByRole('table').getByRole('row')).toHaveCount(4)
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({
        path: `/tmp/rebroid-services-catalog-${width}-${theme}-${test.info().project.name}.png`,
        animations: 'disabled'
      })
    }
    await page.goto('/skeleton-contract-test?editor=features')
    await expect(page.getByRole('navigation', { name: 'breadcrumb' })).toContainText('AdministrationFeatures')
    await expect(page.getByRole('heading', { name: 'Features', exact: true })).toBeVisible()
    const platform = page.getByRole('region', { name: 'Platform', exact: true })
    await expect(platform.getByRole('switch', { name: 'Enable Firewall enforcement' })).toBeEnabled()
    const automation = page.getByRole('region', { name: 'Automation', exact: true })
    await expect(automation).toContainText('OCR perception')
    await expect(automation).toContainText('OCR URL not configured. Set OCR_SIDECAR_BASE_URL.')
    await expect(page.getByRole('switch', { name: /OCR perception/ })).toHaveCount(0)
    await expect(platform.getByRole('link', { name: 'Open image builder' })).toHaveAttribute(
      'href',
      '/admin/docker/images/build'
    )
    await expect(platform.getByRole('switch', { name: 'Disable Image builder' })).toBeChecked()
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({
        path: `/tmp/rebroid-features-${width}-${theme}-${test.info().project.name}.png`,
        animations: 'disabled'
      })
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  const sections = () =>
    Promise.all(
      ['Automation', 'Devices and streaming', 'Platform'].map(name =>
        page.getByRole('region', { name, exact: true }).evaluate(node => {
          const box = node.getBoundingClientRect()
          return { x: box.x, y: box.y, width: box.width }
        })
      )
    )
  await page.goto('/skeleton-contract-test?editor=features-loading')
  const loading = await sections()
  await page.goto('/skeleton-contract-test?editor=features')
  expect(await sections()).toEqual(loading)
  expect(errors).toEqual([])
})

test('Casting shows connection details and links to the Docker Logs tab', async ({ page }) => {
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=display-sessions')
    const heading = page.getByRole('heading', { level: 1, name: 'Display', exact: true })
    await expect(heading).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'breadcrumb' }).locator('[aria-current="page"]')).toHaveText(
      'Display'
    )

    const status = page.locator('header').filter({ has: heading }).getByRole('status')
    const connection = page.getByRole('region', { name: 'Service', exact: true })
    const sessions = page.getByRole('region', { name: 'Sessions' })
    await expect(status).toHaveText('Healthy')
    await expect(page.getByText('Display sidecar API is responding.')).toHaveCount(0)
    const container = connection.getByRole('link', { name: 'rebroid-display-sidecar' })
    const logs = connection.getByRole('link', { name: 'View logs' })
    const restart = connection.getByRole('button', { name: 'Restart display service' })
    await expect(container).toHaveAttribute('href', '/admin/docker/containers/local/preview-display-container')
    await expect(connection.getByRole('link', { name: 'Open Docker container' })).toHaveCount(0)
    await expect(logs).toHaveAttribute('href', '/admin/docker/containers/local/preview-display-container/logs')
    await expect(logs).not.toHaveAttribute('data-slot', 'button')
    await expect(restart).toBeVisible()
    // The links sit in the service section header, above the restart action.
    expect((await logs.boundingBox())!.y).toBeLessThan((await restart.boundingBox())!.y)
    await expect(connection.getByText('Not published')).toBeVisible()
    await expect(sessions.getByRole('table')).toBeVisible()
    const headingBox = (await heading.boundingBox())!
    const statusBox = (await status.boundingBox())!
    expect(statusBox.x).toBeGreaterThan(headingBox.x + headingBox.width)
    expect(statusBox.y + statusBox.height / 2 - (headingBox.y + headingBox.height / 2)).toBeCloseTo(2)
    expect((await connection.boundingBox())!.y).toBeLessThan((await sessions.boundingBox())!.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  }
})

test('Casting lets operators cancel recovery when the active viewer count is unavailable', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=display-offline')
  const restart = page.getByRole('button', { name: 'Restart display service' })
  await restart.click()
  const dialog = page.getByRole('dialog', { name: 'Restart display service?' })
  await expect(dialog).toContainText('The active viewer count is unavailable')
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await expect(restart).toBeFocused()
})

test('Casting truncates long published ports and shows the full value in a tooltip', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=display-published-ports')
  const trigger = page
    .getByRole('region', { name: 'Service', exact: true })
    .getByRole('button', { name: /^40000, 40001/ })
  await expect(trigger).toHaveCSS('text-overflow', 'ellipsis')
  expect(await trigger.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true)

  if (await page.evaluate(() => matchMedia('(pointer: fine)').matches)) await trigger.hover()
  else await trigger.tap()

  const tooltip = page.getByRole('tooltip')
  await expect(tooltip).toContainText('40117, 40118, 40119')
  await expect(trigger).toHaveAttribute('aria-describedby', (await tooltip.getAttribute('id')) ?? '')
  await page.keyboard.press('Escape')
  await expect(tooltip).toBeHidden()
})

test('Service detail pages show linked container names and footer logs', async ({ page }) => {
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=service-orchestrator')
    const service = page.getByRole('region', { name: 'Service', exact: true })
    const related = page.getByRole('region', { name: 'Related settings' })
    await expect(service.getByRole('link', { name: 'rebroid-orchestrator' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/preview-orchestrator-container'
    )
    await expect(service.getByRole('link', { name: 'View logs' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/preview-orchestrator-container/logs'
    )
    await expect(related.getByRole('link', { name: /^Docker diagnostics and limits/ })).toHaveAttribute(
      'href',
      '/admin/docker'
    )
    await expect(related.getByRole('link', { name: /^Android defaults/ })).toHaveAttribute(
      'href',
      '/admin/android/defaults'
    )
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)

    for (const [name, title, containerName] of [
      ['ocr', 'OCR', 'rebroid-ocr-sidecar'],
      ['firewall', 'Firewall', 'rebroid-firewall-agent']
    ]) {
      await page.goto(`/skeleton-contract-test?editor=service-${name}`)
      await expect(page.getByRole('navigation', { name: 'breadcrumb' }).locator('[aria-current="page"]')).toHaveText(
        title
      )
      const summary = page.getByRole('region', { name: 'Service', exact: true })
      const connection = page.getByRole('region', { name: 'Connection' })
      const href = `/admin/docker/containers/local/preview-${name}-container`
      await expect(summary.getByRole('link', { name: containerName, exact: true })).toHaveAttribute('href', href)
      await expect(summary.getByRole('link', { name: 'View logs' })).toHaveAttribute('href', `${href}/logs`)
      expect((await connection.boundingBox())!.y).toBeGreaterThan((await summary.boundingBox())!.y)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    }
  }
})

test('embedded Files keeps folder navigation, filtering, and details in one workspace', async ({ page }) => {
  const directory = {
    name: 'Pictures',
    path: '/data/Pictures',
    type: 'directory',
    sizeBytes: null,
    modifiedAt: null,
    itemCount: 1
  }
  const file = {
    name: 'screen.txt',
    path: '/data/Pictures/screen.txt',
    type: 'file',
    sizeBytes: 1024,
    modifiedAt: null,
    itemCount: null
  }
  await page.route('**/api/bff/devices/preview-app/runtime/files?*', route => {
    const path = new URL(route.request().url()).searchParams.get('path')
    return route.fulfill({ json: { ok: true, requestId: 'preview', data: path === '/data' ? [directory] : [file] } })
  })
  await page.route('**/api/bff/devices/preview-app/runtime/files/upload?*', route =>
    route.fulfill({
      json: {
        ok: true,
        requestId: 'preview',
        data: { ...file, name: 'document.txt', path: '/sdcard/Download/document.txt' }
      }
    })
  )
  await page.goto('/skeleton-contract-test?editor=app-resource&view=files')
  await expect(page.getByRole('button', { name: 'Upload files' })).toBeVisible()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'document.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('preview upload')
  })
  const queue = page.getByRole('region', { name: 'Upload queue' })
  await expect(queue).toHaveAttribute('data-surface', 'panel')
  await expect(queue.getByText('Complete', { exact: true })).toBeVisible()
  await queue.getByRole('button', { name: 'Upload queue' }).click()
  await expect(queue.getByRole('button', { name: 'Upload queue' })).toHaveAttribute('aria-expanded', 'false')
  await queue.getByRole('button', { name: 'Upload queue' }).click()
  await queue.getByRole('button', { name: 'Dismiss document.txt' }).click()
  await expect(queue).toHaveCount(0)
  await expect
    .poll(() =>
      page.getByRole('table').evaluate(table => {
        const scroll = table.parentElement!
        return scroll.scrollWidth - scroll.clientWidth
      })
    )
    .toBe(0)
  const currentFolder = page.getByRole('navigation', { name: 'Current folder' })
  await expect(currentFolder.getByText('Downloads')).toHaveAttribute('aria-current', 'location')
  await page.getByRole('navigation', { name: 'File locations' }).getByRole('button', { name: 'App data' }).click()
  await page.getByRole('button', { name: 'Pictures', exact: true }).press('Enter')
  const folder = currentFolder.getByText('Pictures')
  await expect(folder).toHaveAttribute('aria-current', 'location')
  await expect(folder).toBeFocused()

  await filterGrid(page, 'missing')
  await expect(page.getByText('No matching results')).toBeVisible()
  await filterGrid(page, '')
  const fileButton = page.getByRole('button', { name: 'screen.txt', exact: true })
  await fileButton.click()
  await expect(page.getByRole('dialog', { name: 'File details' })).toContainText(file.path)
  await page.keyboard.press('Escape')
  await expect(fileButton).toBeFocused()
  await currentFolder.getByRole('button', { name: 'App data', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Pictures', exact: true })).toBeVisible()
})

test('external devices use the device workspace and request only the visible verified screen', async ({
  page,
  isMobile
}) => {
  const id = '00000000-0000-4000-8000-000000000001'
  const attachmentId = '00000000-0000-4000-8000-000000000004'
  let requests = 0
  await page.context().addCookies([{ name: viewerPlacementCookie, value: 'right', url: 'http://127.0.0.1:3001' }])
  await page.route('**/api/bff/devices/external/' + id, async route => {
    expect(route.request().postDataJSON()).toEqual({ action: 'viewer', attachmentId, display: 'phone' })
    requests++
    await route.fulfill({
      json: {
        requestId: 'fixture',
        ok: true,
        data: {
          session: {
            id: 'fixture',
            audioSupported: true,
            viewerPath: '/external-display/viewer/display?sessionId=fixture'
          },
          canControl: true,
          canScreenshot: true,
          canClipboard: true
        }
      }
    })
  })
  await page.route('**/external-display/viewer/display?**', route =>
    route.fulfill({ contentType: 'text/html', body: '<body aria-label="Phone screen"></body>' })
  )
  await page.goto('/skeleton-contract-test?editor=external-device-workspace')
  const tabs = page.getByRole('navigation', { name: 'Device sections' })
  await expect(tabs.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
  const pane = page.getByRole('complementary', { name: 'Android device' })
  if (isMobile) {
    expect(requests).toBe(0)
    await tabs.getByRole('button', { name: 'Device', exact: true }).click()
  }
  await expect(pane.locator('iframe')).toBeVisible()
  // The stream can rotate after attachment. Both toolbars sit outside its reported dimensions.
  for (const [width, height] of [
    [2340, 1080],
    [1080, 2340]
  ]) {
    await pane
      .frameLocator('iframe')
      .locator('body')
      .evaluate(
        (_, size) => {
          window.parent.postMessage({ type: 'rebroid-viewer-size', ...size }, window.location.origin)
        },
        { width, height }
      )
    await expect
      .poll(async () => {
        const bounds = await pane.locator('iframe').boundingBox()
        return bounds && Math.abs(bounds.height - (bounds.width * height) / width)
      })
      // The viewer rounds both sides to whole pixels, so a tall stream's height can be off by half a pixel plus the
      // ratio times half a pixel of width.
      .toBeLessThanOrEqual((1 + height / width) / 2)
  }
  if (!isMobile) {
    const screenBounds = await pane.locator('iframe').boundingBox()
    const barBounds = await pane
      .locator('.viewer-chrome')
      .filter({ has: page.getByRole('button', { name: 'Streaming settings' }) })
      .boundingBox()
    expect(barBounds!.x).toBeCloseTo(screenBounds!.x, 0)
    expect(barBounds!.width).toBeCloseTo(screenBounds!.width, 0)
  }
  expect(requests).toBe(1)
  await expect(pane.getByRole('button', { name: 'Back', exact: true })).toBeVisible()
  await expect(pane.getByRole('textbox', { name: 'Clipboard text' })).toHaveCount(0)
  await pane.getByRole('button', { name: 'Device clipboard' }).click()
  await expect(page.getByRole('dialog', { name: 'Device clipboard' })).toBeVisible()
  await page.keyboard.press('Escape')
  if (isMobile) await pane.getByRole('button', { name: 'More device controls' }).click()
  await page.getByRole('button', { name: 'Streaming settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Streaming settings' })
  await expect(settings).toBeVisible()
  await expect(settings.getByText('Sound capture', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  if (isMobile && (await page.getByRole('button', { name: 'Close device controls' }).isVisible()))
    await page.getByRole('button', { name: 'Close device controls' }).click()
  await pane
    .frameLocator('iframe')
    .locator('body')
    .evaluate(() => {
      window.parent.postMessage(
        {
          type: 'rebroid-viewer-stream-status',
          code: 'stream-error',
          severity: 'error',
          blocking: true,
          message: 'display_stream_failed: the encoder stopped.'
        },
        window.location.origin
      )
    })
  await expect(pane.getByRole('heading', { name: 'Live display paused' })).toBeVisible()
  await expect(pane.getByRole('alert')).toContainText('The connection to the device screen was interrupted.')
  // The stage draws its own picture under the words, over all of the stopped display.
  const stage = pane.locator('[data-slot="screen-stage"]')
  await expect(stage).toHaveAttribute('data-mood', 'lost')
  const stopped = (await pane.locator('iframe').boundingBox())!
  const cover = (await stage.locator('> :first-child').boundingBox())!
  expect(cover.x).toBeLessThanOrEqual(stopped.x + 1)
  expect(cover.y).toBeLessThanOrEqual(stopped.y + 1)
  expect(cover.x + cover.width).toBeGreaterThanOrEqual(stopped.x + stopped.width - 1)
  expect(cover.y + cover.height).toBeGreaterThanOrEqual(stopped.y + stopped.height - 1)
  await pane.getByRole('button', { name: 'Retry display' }).click()
  await expect(pane.locator('iframe')).toBeVisible()
  await expect.poll(() => requests).toBe(2)
  // The viewer switches to WebSocket by itself when WebRTC cannot play the screen, and only says so.
  await pane
    .frameLocator('iframe')
    .locator('body')
    .evaluate(() => {
      window.parent.postMessage(
        {
          type: 'rebroid-viewer-stream-status',
          code: 'transport-fallback',
          severity: 'info',
          blocking: false,
          transport: 'websocket',
          message: "WebRTC cannot play this device's video in this browser. The stream uses WebSocket."
        },
        window.location.origin
      )
    })
  if (!isMobile) await expect(pane.getByRole('status').filter({ hasText: 'WebSocket' })).toBeVisible()
  await expect(pane.getByRole('alert')).toHaveCount(0)
  await expect(pane.locator('iframe')).toBeVisible()
  if (isMobile) {
    await page.getByRole('button', { name: 'Back to Overview' }).click()
    await expect(tabs).toBeVisible()
  } else {
    const tabsBox = await tabs.boundingBox()
    const frameBox = await pane.locator('iframe').boundingBox()
    expect(frameBox!.x).toBeGreaterThan(tabsBox!.x + tabsBox!.width)
    expect(frameBox!.height).toBeGreaterThan(frameBox!.width)
  }
})
