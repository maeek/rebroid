import { expect, test, type Page } from '@playwright/test'

const previewUrl = '/skeleton-contract-test?editor=console-player'
const guest = { width: 800, height: 600 }

const connect = async (page: Page, state = '') => {
  await page.goto(state ? `${previewUrl}&view=${state}` : previewUrl)
  const player = page.getByRole('region', { name: 'Virtual machine console' })
  await expect(player).toHaveAttribute('data-state', 'connected', { timeout: 15_000 })
  return player
}

const canvasBox = async (page: Page) => {
  const box = await page.locator('[data-slot=console-screen] canvas').boundingBox()
  if (!box) throw new Error('The screen has no canvas.')
  return box
}

const chooseScaling = async (page: Page, next: string) => {
  await page.getByRole('button', { name: 'Picture and connection' }).click()
  await page.getByRole('radio', { name: next, exact: true }).click()
}

test.describe('console player', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'The panels beside the screen are desktop controls.')
  })

  test('fits the guest to the frame and keeps its aspect ratio', async ({ page }) => {
    await connect(page)
    const frame = await page.locator('[data-slot=console-frame]').boundingBox()
    const canvas = await canvasBox(page)
    expect(canvas.width).toBeLessThanOrEqual(frame!.width + 1)
    expect(canvas.height).toBeLessThanOrEqual(frame!.height + 1)
    expect(canvas.width / canvas.height).toBeCloseTo(guest.width / guest.height, 1)
  })

  test('takes the shape of a desktop, never taller than the window leaves', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await connect(page)
    const frame = (await page.locator('[data-slot=console-frame]').boundingBox())!
    expect(frame.y + frame.height).toBeLessThanOrEqual(720)
    await expect(page.getByRole('separator', { name: 'Console height' })).toHaveCount(0)
  })

  test('shows the guest at its own size with scrollbars in 1:1', async ({ page }) => {
    await connect(page)
    await chooseScaling(page, '1:1')
    await expect.poll(async () => Math.round((await canvasBox(page)).width)).toBe(guest.width)
    expect(Math.round((await canvasBox(page)).height)).toBe(guest.height)
    const frame = page.locator('[data-slot=console-screen] > div')
    await expect(frame).toHaveCSS('overflow', 'auto')
  })

  test('asks the guest to match the frame in Resize guest', async ({ page }) => {
    await connect(page)
    await chooseScaling(page, 'Resize guest')
    const frame = (await page.locator('[data-slot=console-frame]').boundingBox())!
    await expect
      .poll(async () => {
        const canvas = await page.locator('[data-slot=console-screen] canvas').evaluate(element => ({
          width: (element as HTMLCanvasElement).width,
          height: (element as HTMLCanvasElement).height
        }))
        return canvas.width === Math.round(frame.width) && canvas.height === Math.round(frame.height)
      })
      .toBe(true)
  })

  test('closes with the reason and offers Reconnect after idle, but not after a revocation', async ({ page }) => {
    await page.goto(`${previewUrl}&view=idle`)
    await expect(page.getByText('The console closed after being idle.')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Reconnect' })).toBeVisible()
    await page.goto(`${previewUrl}&view=revoked`)
    await expect(page.getByText('Access to this console was withdrawn.')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Reconnect' })).toHaveCount(0)
  })

  test('keeps the same layout in a view-only console', async ({ page }) => {
    await connect(page, 'view-only')
    await expect(page.getByText('View only')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send keys' })).toHaveCount(0)
  })
})

test('shows the keyboard button on a touch screen', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch layout only.')
  await connect(page)
  await expect(page.getByRole('button', { name: 'Keyboard' })).toBeVisible()
  await page.getByRole('button', { name: 'More controls' }).click()
  await expect(page.getByRole('dialog', { name: 'Screen controls' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open full page' })).toBeVisible()
})
