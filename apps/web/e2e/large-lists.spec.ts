import { expect, test } from '@playwright/test'

test('Docker inventory fills the available page and navigates the virtual rows', async ({
  page,
  isMobile
}, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 2294, height: 1337 })
  await page.goto('/skeleton-contract-test?editor=containers-large')
  const grid = page.getByRole('region', { name: 'Docker containers', exact: true })
  const nav = page.getByRole('navigation', { name: 'Docker containers row navigation' })
  const first = grid.getByRole('link', { name: 'worker-001', exact: true })
  const last = grid.getByRole('link', { name: 'worker-240', exact: true })
  const next = nav.getByRole('button', { name: 'Next rows' })
  const end = nav.getByRole('button', { name: 'Last rows' })
  const start = nav.getByRole('button', { name: 'First rows' })

  await expect(first).toBeInViewport()
  await expect(nav.getByText(/^Rows 1–\d+ of 240$/)).toBeVisible()
  await expect(start).toBeDisabled()
  await expect(last).toHaveCount(0)
  const expectGridFits = async () => {
    const height = page.viewportSize()!.height
    const mobileNav = page.getByRole('navigation', { name: 'Mobile navigation' })
    // Phones keep 1rem clear above the bottom dock (--console-bottom-inset).
    const navigationTop = (await mobileNav.isVisible())
      ? (await mobileNav.evaluate(node => node.getBoundingClientRect().top)) - 16
      : height
    // The row navigation sits inside the grid panel; the panel's edge is what meets the page bottom.
    const bounds = await nav.locator('..').boundingBox()
    expect(bounds).not.toBeNull()
    expect(Math.abs(navigationTop - (bounds!.y + bounds!.height))).toBeLessThan(18)
    expect(await grid.evaluate(node => node.clientHeight)).toBeGreaterThan(height * 0.5)
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(height + 1)
  }
  await expectGridFits()
  if (!isMobile) {
    for (const [width, height] of [
      [1440, 900],
      [1024, 768],
      [768, 1024],
      [2294, 1337]
    ]) {
      await page.setViewportSize({ width, height })
      await expectGridFits()
    }
  }
  await next.click()
  await expect(nav.getByText(/^Rows 1–/)).toHaveCount(0)
  await nav.getByRole('button', { name: 'Previous rows' }).click()
  await expect(first).toBeInViewport()
  await grid.focus()
  await grid.press('PageDown')
  await expect(nav.getByText(/^Rows 1–/)).toHaveCount(0)
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await end.click()
  await expect(last).toBeInViewport()
  await expect(end).toBeDisabled()
  await expect(nav.getByText(/–240 of 240$/)).toBeVisible()
  await expect(first).toHaveCount(0)
  expect(await grid.locator('tbody tr[data-grid-row-index]').count()).toBeLessThan(40)
  await expect(grid.getByRole('button', { name: 'Container', exact: true })).toBeInViewport()

  await start.click()
  await expect(first).toBeInViewport()
  await expect(start).toBeDisabled()
  await page.screenshot({ path: testInfo.outputPath('docker-inventory.png') })
})

test('a main grid hugs its rows, keeps its pager below them and uses the free screen', async ({ page, isMobile }) => {
  const measure = () =>
    page.locator('[data-slot="data-grid-panel"]').evaluate(panel => {
      const viewport = panel.querySelector('table')!.parentElement!
      const pager = panel.closest('[data-slot="data-grid"]')!.nextElementSibling!.getBoundingClientRect()
      return {
        hiddenRows: viewport.scrollHeight - viewport.clientHeight,
        gap: pager.top - panel.getBoundingClientRect().bottom,
        freeSpace: innerHeight - pager.bottom,
        pageScroll: document.documentElement.scrollHeight - innerHeight
      }
    })
  for (const height of isMobile ? [844] : [900, 560]) {
    await page.setViewportSize({ width: isMobile ? 390 : 1440, height })
    for (const editor of ['workflows', 'triggers', 'activity', 'activity-loading']) {
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      await expect(page.locator('[data-slot="data-grid-panel"] tbody tr').first()).toBeVisible()
      const layout = await measure()
      expect(layout.gap, `${editor} at ${height}px`).toBeCloseTo(12, 0)
      expect(layout.pageScroll, `${editor} at ${height}px`).toBeLessThanOrEqual(1)
      // Rows only scroll inside the panel once the pager has reached the bottom of the screen.
      if (layout.hiddenRows > 1) expect(layout.freeSpace, `${editor} at ${height}px`).toBeLessThan(110)
    }
  }
})

test('virtualizes a folder and reaches unmounted files with the keyboard', async ({ page }) => {
  const downloadPath = '/data/media/0/Download'
  const files = Array.from({ length: 1_000 }, (_, index) => {
    const name = `report-${String(index + 1).padStart(4, '0')}.csv`
    return { name, path: `${downloadPath}/${name}`, type: 'file', sizeBytes: index, itemCount: null, modifiedAt: null }
  })
  await page.route('**/api/bff/devices/*/runtime/files?*', route =>
    route.fulfill({ json: { ok: true, data: files, requestId: 'virtual-folders' } })
  )

  await page.goto('/skeleton-contract-test?editor=app-resource&view=files')
  const folder = page.getByRole('region', { name: 'Folder entries', exact: true })
  const table = folder.getByRole('table')
  const mountedRows = folder.locator('[data-runtime-file-entry]')
  const first = folder.getByRole('button', { name: 'report-0001.csv', exact: true })
  const last = folder.getByRole('button', { name: 'report-1000.csv', exact: true })

  await first.scrollIntoViewIfNeeded()
  await expect(first).toBeInViewport()
  await expect(table).toHaveAttribute('aria-rowcount', '1001')
  await expect(last).toHaveCount(0)
  expect(await mountedRows.count()).toBeLessThan(32)
  await first.focus()
  await first.press('End')
  await expect(last).toBeFocused()
  await expect(last).toBeInViewport()
  await expect(first).toHaveCount(0)
  expect(await mountedRows.count()).toBeLessThan(32)

  await folder.evaluate(node => (node.scrollTop = 0))
  await expect(first).toBeAttached()
  await expect(last).toBeFocused()
  await last.press('Home')
  await expect(first).toBeFocused()
})

test('virtualizes workflow steps and events without losing failure navigation or expanded events', async ({ page }) => {
  await page.route('**/api/bff/automations/runs/**/events*', route => {
    const after = Number(new URL(route.request().url()).searchParams.get('after'))
    const count = Math.min(1_000 - after, 250)
    const events = Array.from({ length: count }, (_, index) => {
      const sequence = after + index + 1
      return {
        id: `event-${sequence}`,
        runId: 'preview-run',
        ownerUserId: 'preview-owner',
        sequence,
        type: 'step.progress',
        stepId: null,
        parentStepId: null,
        message: `Recorded event ${sequence}`,
        data: {},
        createdAt: '2026-11-07T10:00:00Z'
      }
    })
    return route.fulfill({
      json: {
        ok: true,
        requestId: 'large-run',
        data: { events, nextAfter: after + count < 1_000 ? after + count : null }
      }
    })
  })

  await page.goto('/skeleton-contract-test?editor=failed-run-large')
  await page.getByRole('button', { name: 'View failed step' }).click()
  const steps = page.getByRole('region', { name: 'Workflow steps', exact: true })
  const failed = steps.getByRole('row').filter({ hasText: '1000. Launch app' })
  await expect(failed).toBeFocused()
  await expect(failed).toBeInViewport()
  expect(await steps.getByRole('row').count()).toBeLessThan(32)

  await page.getByRole('tab', { name: 'Events' }).click()
  await expect(page.getByRole('status').filter({ hasText: '1,000 recorded events' })).toBeAttached()
  const events = page.getByRole('region', { name: 'Workflow events scroll area', exact: true })
  const first = events.getByText('Recorded event 1', { exact: true })
  await first.click()
  await expect(first.locator('xpath=ancestor::details')).toHaveAttribute('open', '')
  await page.getByRole('tab', { name: 'Events' }).focus()
  await events.evaluate(node => (node.scrollTop = node.scrollHeight))
  await expect(events.getByText('Recorded event 1000', { exact: true })).toBeInViewport()
  await expect(first).toHaveCount(0)
  expect(await events.getByRole('listitem').count()).toBeLessThan(40)

  await events.evaluate(node => (node.scrollTop = 0))
  await expect(first.locator('xpath=ancestor::details')).toHaveAttribute('open', '')
})
