import { expect, type Page } from '@playwright/test'
import { rowAction } from './row-action'
import { test } from './test'

const openPreview = async (page: Page, view: 'network' | 'container') => {
  await page.route('**/api/bff/shell/recent-devices', route =>
    route.fulfill({ json: { ok: true, data: [], requestId: 'preview' } })
  )
  await page.goto(`/skeleton-contract-test?editor=network-detach&view=${view}`)
}

const openRowMenu = (page: Page, rowName: string) =>
  page.getByRole('row').filter({ hasText: rowName }).getByRole('button', { name: 'Open row actions' }).click()

test('the network page detaches an attached container after explaining what happens', async ({ page }) => {
  await openPreview(page, 'network')
  await expect(page.getByRole('heading', { level: 1, name: 'media-stack' })).toBeVisible()
  await expect(page.getByText('Detach 2 containers to remove this network')).toBeVisible()

  await openRowMenu(page, 'media-jellyfin-1')
  await rowAction(page, 'Detach from network').click()
  const dialog = page.getByRole('dialog', { name: 'Detach “media-jellyfin-1” from “media-stack”?' })
  await expect(dialog).toContainText('Processes inside keep running')
  await expect(dialog).toContainText('Docker Compose attaches it again')
  await expect(dialog.getByRole('button', { name: 'Detach' })).toBeEnabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
})

test('the network page sends a device container to its device instead of detaching it', async ({ page }) => {
  await openPreview(page, 'network')

  await openRowMenu(page, 'rebroid-app-6a0d2f51')
  await rowAction(page, 'Detach from network').click()
  const dialog = page.getByRole('dialog', { name: '“rebroid-app-6a0d2f51” stays on “media-stack”' })
  await expect(dialog).toContainText("Change the device's network settings")
  await expect(dialog.getByRole('link', { name: 'Open machine' })).toHaveAttribute(
    'href',
    '/machines/android/6a0d2f51-8b3c-4f7e-9c21-5d4e3b2a1f00'
  )
  await expect(dialog.getByRole('button', { name: 'Detach' })).toBeDisabled()
})

test('the Networks tab of a container offers Detach beside each network', async ({ page }) => {
  await openPreview(page, 'container')
  await expect(page.getByRole('region', { name: 'Connections' }).getByText('jellyfin', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Detach from media-stack' }).click()
  const dialog = page.getByRole('dialog', { name: 'Detach “media-jellyfin-1” from “media-stack”?' })
  await expect(dialog).toContainText('This is its only network')
  await expect(dialog.getByRole('button', { name: 'Detach' })).toBeEnabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
})
