import { expect } from '@playwright/test'
import { allAreas } from '../src/shared/permissions/access-areas'
import { test } from './test'

const themes = ['light', 'dark', 'oled']

for (const width of [390, 768, 1440, 2048]) {
  for (const editor of ['user', 'user-access', 'group', 'group-permissions', 'group-new']) {
    test(`${editor} fits ${width}px in every theme`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      for (const theme of themes) {
        await page.evaluate(value => {
          document.documentElement.className = value
        }, theme)
        await page.screenshot({
          path: test.info().outputPath(`rebroid-${editor}-${width}-${theme}-${test.info().project.name}.png`),
          fullPage: true,
          animations: 'disabled'
        })
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      }
    })
  }

  test(`user access previews what the groups come to at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=user-access')
    const order = page.getByRole('list', { name: 'Order' })
    await expect(order.getByRole('listitem')).toHaveCount(12)
    await expect(order.getByRole('link', { name: 'Operations team 10', exact: true })).toBeVisible()
    const chips = page.locator('[data-slot="multi-select-combobox"]')
    expect((await chips.boundingBox())!.height).toBeLessThanOrEqual(162)

    await expect(page.getByRole('group', { name: 'Permissions by area' }).getByRole('region')).toHaveCount(
      allAreas.length
    )
    const android = page.getByRole('region', { name: 'Android devices' })
    await android.getByRole('button', { name: /^Android devices/ }).click()
    const create = android.getByRole('listitem').filter({ hasText: 'Create devices of their own.' })
    await expect(create).toContainText('Operations team 10 grants it, overriding the denial from Auditors.')
    await expect(android.getByRole('switch')).toHaveCount(0)

    await expect(page.getByText('From Operations team 10, the last group in the order.')).toBeVisible()
    await order.getByRole('button', { name: 'Remove Operations team 10' }).click()
    await expect(page.getByText('From Operations team 9, the last group in the order.')).toBeVisible()
    await expect(create).toContainText('Operations team 9 grants it, overriding the denial from Auditors.')
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toBeVisible()
  })

  test(`group limits turn on and off at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=group')
    const limited = page.getByRole('switch', { name: 'Open machines' })
    const amount = page.getByRole('spinbutton', { name: 'Open machines' })
    await amount.fill('7')
    await limited.click()
    await expect(amount).toHaveCount(0)
    await limited.click()
    await expect(amount).toBeVisible()
    await page.getByRole('textbox', { name: /^Name/ }).fill('')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('textbox', { name: /^Name/ })).toBeFocused()
    await expect(page.getByText('Enter a name.')).toBeVisible()
  })

  test(`group permissions keep their focus at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=group-permissions')
    const android = page.getByRole('region', { name: 'Android devices' })
    await android.getByRole('button', { name: /^Android devices/ }).click()
    const create = android.getByRole('listitem').filter({ hasText: 'Create devices of their own.' })
    const options = create.getByRole('button', { name: 'More for Create', exact: true })
    await options.click()
    await page.getByRole('menuitem', { name: 'Deny', exact: true }).click()
    await expect(create).toContainText('Denied.')
    await expect(options).toBeFocused()
  })
}

test('profile photo supports native upload, inline errors, and removal', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=user')
  const picker = page.getByRole('button', { name: 'Choose photo', exact: true })
  const chooser = page.waitForEvent('filechooser')
  await picker.focus()
  await page.keyboard.press('Enter')
  await (
    await chooser
  ).setFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ioAAAAASUVORK5CYII=',
      'base64'
    )
  })
  await expect(page.getByRole('button', { name: 'Remove photo', exact: true })).toBeEnabled()
  await expect(page.getByRole('status').filter({ hasText: 'photo.png' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Unsaved changes' })).toContainText('1 unsaved change')
  const image = page.getByAltText(/profile photo$/)
  await expect(image).toBeVisible()
  await page
    .getByLabel('Profile photo', { exact: true })
    .setInputFiles({ name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('not an image') })
  await expect(
    page.getByRole('alert').filter({ hasText: 'Could not prepare the photo. Try another image.' })
  ).toBeVisible()
  await expect(image).toBeVisible()
  await page.getByRole('button', { name: 'Remove photo', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Choose photo', exact: true })).toBeVisible()
  await expect(page.getByText('Could not prepare the photo. Try another image.', { exact: true })).toHaveCount(0)
})
