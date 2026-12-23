import { expect, test } from '@playwright/test'
import { filterGrid } from './filter-grid'
import type { Page } from '@playwright/test'

/** How the workflow starts, its inputs and its last run open from the Start node on the canvas. */
const openStart = (page: Page) =>
  page
    .getByRole('region', { name: 'Workflow canvas' })
    .getByRole('button', { name: 'Edit how the workflow starts and its inputs' })
    // The floating toolbar can cover the node's centre on a short desktop window, so press its free lower right.
    .click({ position: { x: 240, y: 60 } })

test('manages a schedule and one webhook connection from the named workflow', async ({ page }, testInfo) => {
  await page.goto('/skeleton-contract-test?editor=workflow-starts')
  const starts = page.getByRole('region', { name: 'When it runs' })
  if ((page.viewportSize()?.width ?? Infinity) < 640) {
    const runNow = page.getByRole('button', { name: 'Run workflow', exact: true })
    await expect(runNow).toBeVisible()
    const run = (await runNow.boundingBox())!
    const more = (await page.getByRole('button', { name: 'More workflow actions' }).boundingBox())!
    expect(more.y).toBe(run.y)
    expect(more.x - run.x - run.width).toBeCloseTo(8, 0)
  }
  // Each step's card shows how it did in the last run.
  await expect(page.getByRole('img', { name: 'Last run: Failed in 30.0 s' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Last run: Passed in 420 ms' })).toBeVisible()
  await openStart(page)
  await expect(starts.getByRole('heading', { name: 'When it runs' })).toBeVisible()
  const lastRun = page.getByRole('status').filter({ hasText: 'Last run failed' })
  await expect(lastRun).toBeVisible()
  await expect(lastRun.getByRole('link', { name: 'View run' })).toHaveAttribute('href', /\/runs\/morning-run$/)
  await expect(starts.getByText('Release published', { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('workflow-detail.png'), animations: 'disabled' })
  await starts.getByRole('button', { name: 'Edit schedule' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit schedule' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await starts.getByRole('button', { name: 'Review inputs' }).click()
  await expect(
    page.getByRole('dialog', { name: 'Edit listener' }).getByRole('combobox', { name: /^Machine/ })
  ).toHaveValue('Lab B')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await starts.getByRole('button', { name: 'Remove from this workflow' }).click()
  await expect(page.getByRole('dialog', { name: 'Remove listener?' })).toContainText('Daily inventory check')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Remove listener?' })).toHaveCount(0)
  await starts.getByRole('button', { name: 'Add trigger' }).click()
  const chooser = page.getByRole('dialog', { name: 'Add trigger' })
  await chooser.getByRole('button', { name: /^Schedule/ }).click()
  await expect(page.getByRole('dialog', { name: 'New schedule' })).toBeVisible()
  await expect(
    page.getByRole('dialog', { name: 'New schedule' }).getByRole('combobox', { name: /Workflow/ })
  ).toHaveCount(0)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Remove listener?' })).toHaveCount(0)
  await starts.getByRole('button', { name: 'Add trigger' }).click()
  await chooser.getByRole('button', { name: /^Incoming webhook/ }).click()
  // The same dialog continues with the webhook form; nothing stacks on top of it.
  const form = page.getByRole('dialog', { name: 'Add webhook trigger' })
  await expect(form).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(form.getByRole('radio', { name: 'Use an existing webhook' })).toBeChecked()
  const add = form.getByRole('button', { name: 'Add trigger', exact: true })
  await expect(add).toBeDisabled()
  await form.getByRole('combobox', { name: /Webhook/ }).click()
  await page.getByRole('option', { name: 'Release published' }).click()
  await expect(add).toBeDisabled()
  await form.getByRole('combobox', { name: /^Machine/ }).click()
  await page.getByRole('option', { name: /Lab B/ }).click()
  await expect(add).toBeEnabled()
  await form.getByRole('radio', { name: 'Create a new webhook' }).click()
  await expect(form.getByRole('textbox', { name: /Webhook name/ })).toHaveValue('Daily inventory check webhook')
  await expect(form.getByRole('button', { name: 'Create webhook and add trigger' })).toBeEnabled()
  await form.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('dialog', { name: 'Add trigger' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0)
})

test('shows an illustration and a single next action in each empty workflow collection', async ({ page }, testInfo) => {
  for (const [fixture, title, action] of [
    ['workflow-schedules-empty', 'No schedules yet', 'New schedule'],
    ['workflow-webhooks-empty', 'No webhooks yet', 'Create webhook'],
    ['workflow-runs-empty', 'No runs yet', 'New workflow']
  ]) {
    await page.goto('/skeleton-contract-test?editor=' + fixture)
    const empty = page.locator('[data-slot="state-view"]')
    await expect(empty.getByRole('heading', { name: title })).toBeVisible()
    await expect(empty.locator('img')).toHaveAttribute('data-decoded', 'true')
    await expect(page.getByRole('columnheader')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Filters' })).toBeVisible()
    await expect(page.locator('header').getByRole('button', { name: /^Refresh / })).toBeEnabled()
    await expect(empty.getByRole('button')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0)
    await page.screenshot({ path: testInfo.outputPath(fixture + '.png'), animations: 'disabled' })
    if (fixture === 'workflow-runs-empty') {
      await expect(page.getByRole('link', { name: action })).toHaveAttribute('href', '/automations/workflows/new')
    } else {
      await page.getByRole('button', { name: action }).click()
      await expect(page.getByRole('dialog', { name: action })).toBeVisible()
    }
  }

  await page.goto('/skeleton-contract-test?editor=workflow-runs-empty&status=failed')
  await expect(page.getByRole('heading', { name: 'No matching results' })).toBeVisible()
  await page.getByRole('status').getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByRole('heading', { name: 'No runs yet' })).toBeVisible()
})

test('keeps empty trigger and run summaries alongside the editable workflow', async ({ page }, testInfo) => {
  await page.goto('/skeleton-contract-test?editor=workflow-starts-empty')
  await expect(page.getByRole('region', { name: 'Workflow canvas' })).toBeVisible()
  await openStart(page)
  const activity = page.getByRole('region', { name: 'When it runs' })
  await expect(page.getByText(/^Last run/)).toHaveCount(0)
  await expect(activity.getByText('Add a schedule or webhook to start this workflow automatically.')).toBeVisible()
  await expect(activity.getByRole('link', { name: 'Run history' })).toHaveCount(0)
  await expect(activity.locator('img')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('workflow-empty-detail.png'), animations: 'disabled' })
  await activity.getByRole('button', { name: 'Add trigger' }).click()
  await page
    .getByRole('dialog', { name: 'Add trigger' })
    .getByRole('button', { name: /^Schedule\b/ })
    .click()
  await expect(page.getByRole('dialog', { name: 'New schedule' })).toBeVisible()
})

for (const [fixture, collection, pathname] of [
  ['workflows', 'workflows', '/automations/workflows'],
  ['triggers', 'schedules', '/automations/schedules'],
  ['workflow-runs-empty', 'runs', '/skeleton-contract-test']
]) {
  test(`searches and refreshes ${collection} from the collection header`, async ({ page }) => {
    await page.goto('/skeleton-contract-test?editor=' + fixture)
    const header = page.locator('header').filter({ has: page.getByRole('button', { name: /^Refresh / }) })
    const refresh = header.getByRole('button', { name: 'Refresh ' + collection })
    const refreshed = page.waitForRequest(
      request => new URL(request.url()).pathname === '/skeleton-contract-test' && request.headers().rsc === '1'
    )
    await refresh.click()
    await refreshed
    await expect(page.getByRole('button', { name: 'Filters' })).toBeEnabled()
    const submitted = page.waitForRequest(request => {
      const url = new URL(request.url())
      return url.pathname === pathname && url.searchParams.get('q') === 'inventory'
    })
    await page.getByRole('button', { name: 'Filters' }).click()
    await page.getByRole('dialog').getByRole('searchbox').fill('inventory')
    await submitted
  })
}

test('filters and refreshes incoming webhooks from the collection header', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=workflow-webhooks')
  const header = page.locator('header')
  await filterGrid(page, 'Uploads')
  await expect(page.getByRole('link', { name: 'Incoming uploads' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Release published' })).toHaveCount(0)
  await header.getByRole('button', { name: 'Refresh webhooks' }).click()
  await expect(page.getByRole('group', { name: 'Active filters' })).toContainText('Uploads')
  await page.getByRole('button', { name: 'Remove Contains text filter' }).click()
  await expect(page.getByRole('link', { name: 'Release published' })).toBeVisible()
})

test('retains the workflow collection header controls while loading', async ({ page }) => {
  for (const fixture of [
    'workflows-loading',
    'triggers-loading',
    'workflow-webhooks-loading',
    'workflow-runs-loading'
  ]) {
    await page.goto('/skeleton-contract-test?editor=' + fixture + '&q=inventory')
    const header = page.locator('header').filter({ has: page.getByRole('button', { name: /^Refresh / }) })
    await expect(page.getByRole('button', { name: /^Filters/ })).toBeDisabled()
    await expect(header.getByRole('button', { name: /^Refresh / })).toBeDisabled()
    if (fixture !== 'workflow-webhooks-loading')
      await expect(page.getByRole('group', { name: 'Active filters' })).toContainText('inventory')
  }
})
