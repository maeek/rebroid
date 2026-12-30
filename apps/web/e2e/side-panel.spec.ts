import { expect } from '@playwright/test'
import { test } from './test'

// Only a build has the code of React Compiler, which once made a panel close itself as soon as it opened.
test('the details of a row and the notifications stay open, and replace each other', async ({ page, isMobile }) => {
  test.skip(isMobile, 'The panels need the width of a desktop.')
  await page.setViewportSize({ width: 1600, height: 950 })
  await page.goto('/skeleton-contract-test?editor=vm-raw-machines')
  const details = page.locator('[data-slot="data-grid-details"]')
  const notifications = page.locator('[data-slot="notification-panel"]')
  const row = page.getByRole('row').nth(1)
  const openDetails = () => row.getByRole('cell').nth(3).click()

  await openDetails()
  await expect(row).toHaveAttribute('aria-current', 'true')
  await expect(details).toBeVisible()
  await expect(page).toHaveURL(/[?&]details=/)

  await page.getByRole('button', { name: /^Notifications/ }).click()
  await page.getByRole('button', { name: 'Open beside the page' }).click()
  await expect(notifications).toBeVisible()
  await expect(details).toHaveCount(0)
  await expect(page).not.toHaveURL(/[?&]details=/)
  await expect(notifications).toBeVisible()

  await openDetails()
  await expect(details).toBeVisible()
  await expect(notifications).toHaveCount(0)
  await expect(page).toHaveURL(/[?&]details=/)
})
