import { expect, test } from '@playwright/test'

test('the illustration and its accent appear together after loading, without moving the heading', async ({ page }) => {
  let release!: () => void
  const pending = new Promise<void>(resolve => {
    release = resolve
  })
  await page.route(/\/illustrations\/unavailable\.(avif|webp)$/, async route => {
    await pending
    await route.continue()
  })

  await page.goto('/skeleton-contract-test?editor=failure-unavailable', { waitUntil: 'domcontentloaded' })
  const artwork = page.locator('[data-slot="state-illustration"]')
  const heading = page.getByRole('heading', { level: 2 })
  try {
    await expect(heading).toBeVisible()
    await expect(artwork).toHaveCSS('opacity', '0')
    // The heading gets wider when the web font replaces the fallback, which has nothing to do with the artwork.
    await page.evaluate(() => document.fonts.ready)
    const before = await heading.boundingBox()
    release()
    await expect(artwork).toHaveCSS('opacity', '1')
    expect(await heading.boundingBox()).toEqual(before)
  } finally {
    release()
  }
})

test('notification padding lets clicks reach the viewer while toasts remain dismissible', async ({ page }) => {
  await page.goto('/skeleton-contract-test')

  const notifications = page.getByRole('region', { name: 'Notifications' }).last()
  await notifications.evaluate(viewport => {
    const bounds = viewport.getBoundingClientRect()
    const frame = document.createElement('iframe')
    frame.title = 'Test viewer'
    frame.srcdoc = '<input type="checkbox" aria-label="Viewer control" style="position:absolute;inset:0;margin:0">'
    Object.assign(frame.style, {
      position: 'fixed',
      left: `${bounds.left + bounds.width / 2}px`,
      top: `${bounds.bottom - 16}px`,
      width: '64px',
      height: '16px',
      zIndex: '90'
    })
    viewport.before(frame)
  })

  const viewerControl = page.frameLocator('iframe[title="Test viewer"]').getByRole('checkbox')
  await viewerControl.click({ timeout: 2000 })
  await expect(viewerControl).toBeChecked()

  await page.getByRole('button', { name: 'Show success toast' }).click()
  const toast = notifications.getByTestId('toast-success')
  await expect(toast).toBeVisible()
  await viewerControl.click()
  await expect(viewerControl).not.toBeChecked()
  await toast.hover()
  await toast.getByRole('button', { name: 'Close' }).click()
  await expect(toast).toBeHidden()
})

test('section and grid feedback stays compact, readable, and actionable at every viewport', async ({ page }) => {
  for (const width of [390, 768, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1100 })
    await page.goto('/skeleton-contract-test?editor=feedback')
    await page.addStyleTag({
      content: '*, *::before, *::after { transition: none !important; animation: none !important; }'
    })
    const limits = page.getByRole('region', { name: 'Operation limits' })
    expect((await limits.boundingBox())!.height).toBeLessThan(300)
    const filtered = page.getByRole('status').filter({ hasText: 'No matching results' })
    const artwork = filtered.locator('[data-slot="state-illustration"]')
    await artwork.locator('img').evaluate((img: HTMLImageElement) => img.decode())
    await expect(artwork.locator('img')).toHaveAttribute('src', '/illustrations/search.webp')
    await expect(artwork).toHaveCSS('width', width === 390 ? '144px' : '176px')
    await expect(filtered.getByRole('button', { name: 'Clear search' })).toBeInViewport()
    // The grid panel keeps a transparent 1px border, so no divider shows under the empty state.
    await expect(filtered.locator('..')).toHaveCSS('border-bottom-color', 'rgba(0, 0, 0, 0)')
    await expect(page.getByRole('table').locator('..')).toHaveCSS('border-bottom-width', '0px')
    const bounds = await filtered.boundingBox()
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({
        path: `/tmp/rebroid-feedback-${width}-${theme}-${test.info().project.name}.png`,
        fullPage: true
      })
    }
    await filtered.getByRole('button', { name: 'Clear search' }).click()
    await expect(page.getByRole('heading', { name: 'No models added' })).toBeVisible()
    await expect(page.getByRole('columnheader', { name: /Model/ })).toBeVisible()
    await limits.getByRole('button', { name: 'Try again' }).click()
    await expect(limits).toContainText('Settings loaded')
    await expect(limits.getByRole('alert')).toHaveCount(0)
  }
})
