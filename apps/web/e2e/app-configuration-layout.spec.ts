import { expect } from '@playwright/test'
import { test } from './test'
import type { Page } from '@playwright/test'

const mockResourceLimits = (page: Page) =>
  page.route('**/api/bff/platform/resource-limits', route =>
    route.fulfill({
      json: {
        ok: true,
        requestId: 'app-configuration-layout',
        data: { maxMemoryMb: 8192, maxCpuCpus: 4, hostMemoryBytes: 32 * 1024 ** 3, hostCpuCores: 8 }
      }
    })
  )

const sectionBoxes = (page: Page) =>
  page.locator('[data-slot="settings-section"]').evaluateAll(sections =>
    sections.map(section => {
      const { x, y, width } = section.getBoundingClientRect()
      return { x, y, width }
    })
  )

test('Configuration adapts the identity, runtime summary and limits to the available width', async ({
  page,
  baseURL
}) => {
  await mockResourceLimits(page)
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 1100 })
    if (width === 1440) {
      await page.context().addCookies([{ name: 'rebroid-viewer-placement', value: 'right', url: baseURL! }])
    }
    await page.goto('/skeleton-contract-test?editor=app-resource&view=configuration')

    const device = page.getByRole('region', { name: 'Device', exact: true })
    const name = device.getByRole('textbox', { name: /Name/ })
    const changeIcon = device.getByRole('button', { name: 'Change icon', exact: true })
    await expect(name).toHaveValue('Inventory worker')
    const app = page.getByRole('region', { name: 'App', exact: true })
    await expect(app).toContainText('inventory.apk')
    await expect(app.getByRole('button', { name: 'Replace', exact: true })).toBeVisible()
    await expect(app.getByRole('button', { name: 'From library', exact: true })).toBeVisible()

    const environment = page.getByRole('region', { name: 'Android environment', exact: true })
    await expect(environment.getByRole('combobox', { name: 'Android image' })).toHaveValue(
      'redroid/redroid:16.0.0-latest'
    )
    await expect(environment).toContainText('1080 × 2340 px')
    await expect(environment.getByRole('link', { name: 'Network', exact: true })).toHaveAttribute(
      'href',
      '/machines/android/preview-app/network'
    )

    const resources = page.getByRole('region', { name: 'Lifecycle and resources', exact: true })
    const timeout = resources.getByRole('spinbutton', { name: 'Inactivity timeout' })
    const ram = resources.getByRole('spinbutton', { name: 'RAM limit' })
    const cpu = resources.getByRole('spinbutton', { name: 'CPU limit' })
    const nameBox = (await name.boundingBox())!
    const iconBox = (await changeIcon.boundingBox())!
    if (width > 320) expect(iconBox.x).toBeGreaterThan(nameBox.x + nameBox.width)
    else expect(iconBox.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height)
    for (const [first, second] of [
      [timeout, ram],
      [ram, cpu]
    ]) {
      const firstBox = (await first.boundingBox())!
      const secondBox = (await second.boundingBox())!
      expect(secondBox.y).toBeGreaterThan(firstBox.y + firstBox.height)
    }
    for (const [input, slider, maximum, total] of [
      [ram, 'Adjust RAM limit', '8,192 MB max', 'Host total 32 GiB'],
      [cpu, 'Adjust CPU limit', '4 cores max', 'Host total 8 logical CPUs']
    ] as const) {
      await expect(resources.getByRole('slider', { name: slider })).toBeVisible()
      await expect(input).toHaveAccessibleDescription(new RegExp(total))
      const inputBox = (await input.boundingBox())!
      const maximumBox = (await resources.getByText(maximum, { exact: true }).boundingBox())!
      const totalBox = (await resources.getByText(total, { exact: true }).boundingBox())!
      expect(totalBox.y).toBeGreaterThan(inputBox.y + inputBox.height)
      expect(maximumBox.y).toBeGreaterThan(inputBox.y + inputBox.height)
    }

    await environment.getByText('Container arguments', { exact: true }).click()
    const args = environment.getByRole('textbox', { name: 'Runtime arguments' })
    await args.fill('androidboot.redroid_width=1920 androidboot.redroid_height=1080 androidboot.redroid_dpi=240')
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeVisible()
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await page.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: 'Discard' }).click()
    const ready = await sectionBoxes(page)

    await page.goto('/skeleton-contract-test?editor=app-resource-loading&view=configuration')
    await expect(page.getByRole('region', { name: 'Android environment', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Change icon', exact: true })).toBeDisabled()
    const columns = (boxes: { x: number; width: number }[]) => boxes.map(({ x, width: boxWidth }) => ({ x, boxWidth }))
    expect(columns(await sectionBoxes(page))).toEqual(columns(ready))
  }
})

test('Create app keeps sliders and exact limits in sync and can reset to the default', async ({ page }) => {
  await mockResourceLimits(page)
  await page.goto('/skeleton-contract-test?editor=app')
  await page.getByRole('button', { name: 'Change lifecycle and resources' }).click()

  const ram = page.getByRole('spinbutton', { name: 'RAM limit', exact: true })
  const ramSlider = page.getByRole('slider', { name: 'Adjust RAM limit' })
  const cpu = page.getByRole('spinbutton', { name: 'CPU limit', exact: true })
  const cpuSlider = page.getByRole('slider', { name: 'Adjust CPU limit' })

  await expect(ramSlider).toHaveAttribute('aria-valuetext', 'Default')
  await ramSlider.press('End')
  await expect(ram).toHaveValue('8192')
  await ram.fill('4096')
  await expect(ramSlider).toHaveAttribute('aria-valuenow', '4096')

  await expect(cpuSlider).toHaveAttribute('aria-valuetext', 'Default')
  await cpu.fill('1.5')
  await cpuSlider.press('ArrowRight')
  await expect(cpu).toHaveValue('1.6')
  await page.getByRole('button', { name: 'Reset CPU limit to default' }).click()
  await expect(cpu).toHaveValue('')
  await expect(cpuSlider).toHaveAttribute('aria-valuetext', 'Default')
})

test('Selecting an app icon prepares a preview until Save', async ({ page }) => {
  await mockResourceLimits(page)
  await page.goto('/skeleton-contract-test?editor=app-resource&view=configuration')
  const writes: string[] = []
  page.on('request', request => {
    if (request.method() === 'POST') writes.push(request.url())
  })
  const saveBar = page.getByRole('region', { name: 'Unsaved changes' })
  const icon = page.getByLabel('App icon', { exact: true })

  await expect(saveBar).toHaveCount(0)
  await icon.setInputFiles({
    name: 'icon.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=',
      'base64'
    )
  })
  await expect(saveBar).toContainText('1 unsaved change')
  await expect(saveBar.getByRole('button', { name: 'Save changes' })).toBeEnabled()
  expect(writes).toEqual([])

  await page.getByRole('button', { name: 'Undo icon change' }).click()
  await expect(saveBar).toHaveCount(0)
  expect(writes).toEqual([])
})
