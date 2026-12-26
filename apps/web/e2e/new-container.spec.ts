import { expect, test } from '@playwright/test'
import { hitArea } from './touch-target'

test('an app is found by its purpose and starts from its card', async ({ page, isMobile }, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=new-container')
  await expect(page.getByRole('heading', { name: 'App or desktop', level: 1 })).toBeVisible()
  const start = page.getByRole('button', { name: 'Start LibreOffice', exact: true })
  // The button is there without a pointer on the card, and the whole card answers for it.
  await expect(start).toBeVisible()
  if (isMobile) expect((await hitArea(start)).height).toBeGreaterThanOrEqual(44)
  const card = page.getByRole('listitem').filter({ hasText: 'LibreOffice' })
  await card.scrollIntoViewIfNeeded()
  const box = (await card.boundingBox())!
  const nameOnTop = await page.evaluate(
    ([x, y]) => document.elementFromPoint(x, y)?.getAttribute('aria-label'),
    [box.x + 24, box.y + 24]
  )
  expect(nameOnTop).toBe('Start LibreOffice')

  // A second action on a card stays its own.
  const chromium = page.getByRole('listitem').filter({ hasText: 'You have one (Running)' })
  await expect(chromium.getByRole('link', { name: 'Open Chromium' })).toBeVisible()
  await chromium.getByRole('button', { name: 'Start another Chromium' }).click({ trial: true })
  await expect(page.getByRole('button', { name: 'Start Thunderbird' })).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('cards.png'), fullPage: true })

  await page.getByRole('searchbox', { name: 'Search apps and desktops' }).fill('spreadsheet')
  await expect(page.getByRole('listitem').filter({ hasText: 'Chromium' })).toHaveCount(0)
  await expect(start).toBeVisible()
})

test('asks only about the files where that is up to the user', async ({ page }, testInfo) => {
  await page.goto('/skeleton-contract-test?editor=new-container')
  await page.getByRole('button', { name: 'Start Debian desktop' }).click()
  const dialog = page.getByRole('dialog', { name: 'Keep your files in Debian desktop?' })
  await expect(dialog.getByRole('radio', { name: 'Keep files' })).toBeChecked()
  await expect(dialog.getByRole('textbox')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Start', exact: true })).toBeInViewport({ ratio: 0.99 })
  await page.screenshot({ path: testInfo.outputPath('files.png') })
})
