import { expect, test } from '@playwright/test'

test('device setup choices retain their layout while loading and fit the phone', async ({
  page,
  isMobile
}, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1680, height: 900 })
  await page.goto('/skeleton-contract-test?editor=add-device')
  const group = page.getByRole('group', { name: 'Device setup options' })
  const managed = group.getByRole('link', { name: 'Create virtual device' })
  const external = group.getByRole('link', { name: 'Connect existing device' })
  await expect(managed).toHaveAttribute('href', '/devices/new?kind=managed')
  await expect(external).toHaveAttribute('href', '/devices/new?kind=external')
  await expect(managed.locator('img')).toHaveAttribute('src', '/illustrations/device-frame.webp')
  await expect.poll(() => managed.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(384)
  await expect(external.locator('img')).toHaveAttribute('data-decoded', 'true')
  const card = (await managed.boundingBox())!
  const next = (await external.boundingBox())!
  const container = (await group.boundingBox())!
  const header = page.locator('header').filter({ has: page.getByRole('heading', { name: 'Add device' }) })
  const aligned = isMobile ? header.getByRole('navigation') : header.getByRole('heading', { name: 'Add device' })
  expect(card.x).toBeCloseTo((await aligned.boundingBox())!.x, 0)
  if (isMobile) {
    expect(next.y).toBeGreaterThan(card.y + card.height)
    expect(card.height).toBeLessThan(160)
  } else {
    expect(next.y).toBe(card.y)
    expect(container.width).toBeGreaterThan(900)
    expect(container.width).toBeLessThanOrEqual(1089)
  }
  await managed.focus()
  await page.keyboard.press('Tab')
  await expect(external).toBeFocused()
  await page.screenshot({ path: testInfo.outputPath('add-device.png') })
  await page.goto('/skeleton-contract-test?editor=add-device-loading')
  const skeleton = page.getByRole('group', { name: 'Device setup options' })
  await expect(skeleton).toHaveAttribute('aria-busy', 'true')
  await expect(skeleton.getByRole('link')).toHaveCount(0)
  const placeholder = (await skeleton.locator(':scope > div').first().boundingBox())!
  expect(placeholder.x).toBeCloseTo(card.x, 0)
  expect(placeholder.width).toBeCloseTo(card.width, 0)
  expect(Math.abs(placeholder.height - card.height)).toBeLessThan(30)
})
test('Customize is a compact keyboard-operable button next to its chevron', async ({ page, isMobile }, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=app')
  const trigger = page.getByRole('button', { name: 'Customize' })
  const text = trigger.getByText('Customize', { exact: true })
  const chevron = trigger.locator('svg')
  await trigger.scrollIntoViewIfNeeded()
  const box = (await trigger.boundingBox())!
  const label = (await text.boundingBox())!
  const icon = (await chevron.boundingBox())!
  expect(box.width).toBeLessThan(180)
  expect(box.height).toBeGreaterThanOrEqual(isMobile ? 44 : 36)
  expect(icon.x - label.x - label.width).toBeGreaterThanOrEqual(0)
  expect(icon.x - label.x - label.width).toBeLessThan(16)
  await trigger.focus()
  await page.keyboard.press('Space')
  await expect(trigger).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Enter')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await page.screenshot({ path: testInfo.outputPath('customize.png') })
  await page.goto('/skeleton-contract-test?editor=app-loading')
  const pending = page.locator('button').filter({ hasText: 'Customize' })
  const pendingBox = (await pending.boundingBox())!
  expect(pendingBox.width).toBeCloseTo(box.width, 0)
  expect(pendingBox.height).toBeCloseTo(box.height, 0)
})
