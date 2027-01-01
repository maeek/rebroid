import { expect } from '@playwright/test'
import { test } from './test'

test('device setup choices retain their layout while loading and fit the phone', async ({
  page,
  isMobile
}, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1680, height: 900 })
  await page.goto('/skeleton-contract-test?editor=add-device')
  const group = page.getByRole('group', { name: 'Machine kinds' })
  const managed = group.getByRole('link', { name: 'Android device' })
  const external = group.getByRole('link', { name: 'External Android' })
  await expect(managed).toHaveAttribute('href', '/machines/new/android')
  await expect(external).toHaveAttribute('href', '/machines?connect=external')
  await expect(managed.locator('img')).toHaveAttribute('src', '/illustrations/device-frame.webp')
  await expect.poll(() => managed.locator('img').evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(384)
  await expect(external.locator('img')).toHaveAttribute('data-decoded', 'true')
  const card = (await managed.boundingBox())!
  const next = (await external.boundingBox())!
  const container = (await group.boundingBox())!
  const header = page.locator('header').filter({ has: page.getByRole('heading', { name: 'New machine' }) })
  const aligned = isMobile ? header.getByRole('navigation') : header.getByRole('heading', { name: 'New machine' })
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
})
test('every kind has a card whose rows each add one machine', async ({ page, isMobile }, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1680, height: 900 })
  await page.goto('/skeleton-contract-test?editor=add-device-every-kind')
  const card = (name: string) => page.getByRole('region', { name })
  await expect(card('Android').getByRole('link')).toHaveText(['New device', 'Connect a phone'])
  await expect(card('Another computer').getByRole('link', { name: 'SSH' })).toHaveAttribute('href', '/machines/new/ssh')
  const more = card('Virtual machine').getByRole('link', { name: 'And 2 more…' })
  await expect(more).toHaveAttribute('href', '/machines/new/vm')
  const apps = card('App or desktop')
  // The one that is open already comes first, and opens instead of starting another.
  await expect(apps.getByRole('listitem').first().getByRole('link')).toHaveAttribute('href', /\/machines\/containers\//)
  await expect(apps.getByRole('listitem')).toHaveCount(4)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('cards.png'), fullPage: true })

  await page.goto('/skeleton-contract-test?editor=add-device-every-kind&kinds=remote-desktop')
  const protocols = page.getByRole('group', { name: 'Machine kinds' }).getByRole('link')
  await expect(protocols).toHaveCount(3)
  await expect(protocols.first()).toHaveAttribute('href', '/machines/new/rdp')
})
test('lifecycle and resources is a compact keyboard-operable disclosure', async ({ page, isMobile }, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=app')
  const trigger = page.getByRole('button', { name: 'Change lifecycle and resources' })
  await trigger.scrollIntoViewIfNeeded()
  const box = (await trigger.boundingBox())!
  expect(box.width).toBeLessThan(180)
  expect(box.height).toBeGreaterThanOrEqual(isMobile ? 44 : 32)
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await trigger.focus()
  await page.keyboard.press('Space')
  const hide = page.getByRole('button', { name: 'Hide lifecycle and resources' })
  await expect(hide).toHaveAttribute('aria-expanded', 'true')
  await expect(hide).toBeFocused()
  await expect(page.getByRole('spinbutton', { name: 'Inactivity timeout' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await expect(trigger).toBeFocused()
  await page.screenshot({ path: testInfo.outputPath('lifecycle-disclosure.png') })
})
