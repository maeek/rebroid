import { expect, test } from '@playwright/test'
import { filterGrid } from './filter-grid'

test('manages a schedule and one webhook connection from the named workflow', async ({ page }, testInfo) => {
  await page.goto('/skeleton-contract-test?editor=workflow-starts')
  const starts = page.getByRole('region', { name: 'Workflow activity' })
  if ((page.viewportSize()?.width ?? Infinity) < 640) {
    const run = (await page.getByRole('button', { name: 'Run now', exact: true }).boundingBox())!
    const more = (await page.getByRole('button', { name: 'More workflow actions' }).boundingBox())!
    expect(more.y).toBe(run.y)
    expect(more.x - run.x - run.width).toBeCloseTo(8, 0)
  }
  await expect(starts.getByRole('heading', { name: 'When it runs' })).toBeVisible()
  await expect(starts.getByRole('link', { name: 'failed at wait_for_sign_in' })).toHaveAttribute(
    'href',
    /run=morning-run/
  )
  await expect(starts.getByText('Release published', { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('workflow-detail.png'), animations: 'disabled' })
  await starts.getByRole('button', { name: 'Edit schedule' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit schedule' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await starts.getByRole('button', { name: 'Review inputs' }).click()
  await expect(page.getByRole('dialog', { name: 'Edit listener bindings' })).toContainText('Lab B')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await starts.getByRole('button', { name: 'Remove from this workflow' }).click()
  await expect(page.getByRole('dialog', { name: 'Remove from this workflow' })).toContainText('Daily inventory check')
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await starts.getByRole('button', { name: 'Add trigger' }).click()
  await starts.getByRole('button', { name: 'Incoming webhook' }).click()
  const form = page.getByRole('dialog', { name: 'Add webhook trigger' })
  const add = form.getByRole('button', { name: 'Add webhook trigger' })
  await expect(add).toBeDisabled()
  await form.getByRole('combobox', { name: /Webhook endpoint/ }).click()
  await page.getByRole('option', { name: 'Release published' }).click()
  await expect(add).toBeDisabled()
  await form.getByRole('combobox', { name: /Target device/ }).click()
  await page.getByRole('option', { name: /Lab B/ }).click()
  await expect(add).toBeEnabled()
  await expect(form).toContainText('When Release published receives a request, run Daily inventory check on Lab B.')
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
      await expect(page.getByRole('link', { name: action })).toHaveAttribute('href', '/automations/create')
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
  const activity = page.getByRole('region', { name: 'Workflow activity' })
  await expect(activity.getByText('No runs yet')).toBeVisible()
  await expect(activity.getByText('Add a schedule or webhook to start this workflow automatically.')).toBeVisible()
  await expect(activity.getByRole('link', { name: 'Run history' })).toHaveCount(0)
  await expect(activity.locator('img')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Step sequence' })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('workflow-empty-detail.png'), animations: 'disabled' })
  await activity.getByRole('button', { name: 'Add trigger' }).click()
  await activity.getByRole('button', { name: 'Schedule' }).click()
  await expect(page.getByRole('dialog', { name: 'New schedule' })).toBeVisible()
})

for (const [fixture, collection, pathname] of [
  ['workflows', 'workflows', '/automations'],
  ['triggers', 'schedules', '/automations/triggers'],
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
