import { expect, test } from '@playwright/test'

test('an app is found by its purpose and set up in a dialog', async ({ page, isMobile }, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=new-container')
  await expect(page.getByRole('heading', { name: 'App or desktop', level: 1 })).toBeVisible()
  const firefox = page.getByRole('button', { name: 'Firefox', exact: true })
  const brave = page.getByRole('button', { name: 'Brave', exact: true })
  const card = (await firefox.boundingBox())!
  if (isMobile) expect((await brave.boundingBox())!.y).toBeGreaterThan(card.y + card.height)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('catalogue.png') })

  await page.getByRole('searchbox', { name: 'Search apps and desktops' }).fill('spreadsheet')
  await expect(firefox).toHaveCount(0)
  await page.getByRole('button', { name: 'LibreOffice', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'LibreOffice' })
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveAttribute('placeholder', 'LibreOffice')
  await expect(dialog.getByRole('button', { name: 'Start', exact: true })).toBeInViewport({ ratio: 0.99 })
  await page.screenshot({ path: testInfo.outputPath('dialog.png') })
  await dialog.getByText('Options').click()
  await expect(dialog.getByRole('spinbutton', { name: 'Memory' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Start', exact: true }).scrollIntoViewIfNeeded()
  await expect(dialog.getByRole('button', { name: 'Start', exact: true })).toBeInViewport({ ratio: 0.99 })
  await page.screenshot({ path: testInfo.outputPath('options.png') })
})
