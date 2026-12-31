import { expect } from '@playwright/test'
import { test } from './test'

test('mobile Back protects a schedule draft and returns to the previous page after dismissal', async ({
  page,
  isMobile
}) => {
  test.skip(!isMobile, 'Mobile navigation registers dialogs in browser history.')
  const previous = '/skeleton-contract-test?editor=device-inventory'
  const schedules = '/skeleton-contract-test?editor=triggers'
  await page.goto(previous)
  await page.goto(schedules)
  const open = page.getByRole('button', { name: 'New schedule', exact: true })
  await open.click()
  const form = page.getByRole('dialog', { name: 'New schedule', exact: true })
  const description = form.getByRole('textbox', { name: 'Description', exact: true })
  await description.fill('Keep this draft')

  await page.goBack()
  const discard = page.getByRole('dialog', { name: 'Discard schedule draft?' })
  await expect(discard).toBeVisible()
  await expect(page).toHaveURL(schedules)
  await page.goBack()
  await expect(discard).toHaveCount(0)
  await expect(description).toHaveValue('Keep this draft')

  await page.goBack()
  await discard.getByRole('button', { name: 'Discard draft' }).click()
  await expect(form).toHaveCount(0)
  await expect(discard).toHaveCount(0)
  await expect(page).toHaveURL(schedules)
  await open.click()
  await expect(description).toBeEmpty()
  await page.goBack()
  await expect(form).toHaveCount(0)
  await expect(discard).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(previous)
})

test('trigger creation supports contextual resource search and reusable tags without overflow', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  for (const width of [390, 768, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1100 })
    await page.goto('/skeleton-contract-test?editor=triggers')
    const open = page.getByRole('button', { name: 'New schedule', exact: true })
    await open.click()
    const dialog = page.getByRole('dialog', { name: 'New schedule', exact: true })
    await dialog.getByRole('textbox', { name: 'Description', exact: true }).fill('Nightly warehouse reconciliation.')
    const workflow = dialog.getByRole('combobox', { name: /^Workflow/ })
    await workflow.fill('warehouse')
    await expect(page.getByRole('option')).toHaveCount(1)
    await workflow.press('ArrowDown')
    await workflow.press('Enter')
    await expect(workflow).toHaveValue('Daily inventory check')
    await expect(workflow).toHaveAccessibleDescription(/warehouse-workflow/)
    const app = dialog.getByRole('combobox', { name: /^Machine/ })
    await app.fill('reports-app')
    await page.getByRole('option', { name: /Reports worker/ }).click()
    await expect(app).toHaveAccessibleDescription(/reports-app/)
    await expect(dialog.getByRole('textbox', { name: /^Name/ })).toHaveValue('Daily inventory check on Reports worker')

    const tags = dialog.getByRole('combobox', { name: 'Tags', exact: true })
    await tags.fill('smoke')
    await page.getByRole('option', { name: 'smoke', exact: true }).click()
    await tags.fill('Release QA')
    await page.getByRole('option', { name: 'Create “Release QA”', exact: true }).click()
    await expect(dialog.getByRole('button', { name: 'Remove Release QA', exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Remove smoke', exact: true })).toBeVisible()
    await tags.click()
    await tags.press('Escape')
    await expect(dialog).toBeVisible()

    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      await dialog.evaluate(node => {
        node.scrollTop = 0
      })
      await expect(dialog.getByRole('textbox', { name: /^Name/ })).toBeInViewport()
      expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({
        path: test.info().outputPath(`rebroid-trigger-create-${width}-${theme}-${test.info().project.name}.png`),
        animations: 'disabled'
      })
      const save = dialog.getByRole('button', { name: 'Create schedule', exact: true })
      await save.scrollIntoViewIfNeeded()
      await expect(save).toBeEnabled()
      await expect(save).toBeInViewport()
    }
    await dialog.getByRole('textbox', { name: 'Description', exact: true }).press('Escape')
    const discard = page.getByRole('dialog', { name: 'Discard schedule draft?' })
    await discard.getByRole('button', { name: 'Keep editing' }).click()
    await expect(dialog.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(
      'Nightly warehouse reconciliation.'
    )
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    await discard.getByRole('button', { name: 'Discard draft' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(open).toBeFocused()
    await open.click()
    await expect(dialog.getByRole('textbox', { name: 'Description', exact: true })).toBeEmpty()
    await expect(dialog.getByRole('button', { name: 'Remove Release QA', exact: true })).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  }
  expect(errors).toEqual([])
})

test('schedules a workflow for virtual machines on one of them', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=triggers&state=virtual-machines')
  const row = page.getByRole('row', { name: /Nightly restart/ })
  await expect(row.getByRole('link', { name: 'Build server', exact: true }).filter({ visible: true })).toBeVisible()
  await expect(row.getByText('Skipped', { exact: true })).toBeVisible()
  await expect(row.getByText('The virtual machine’s host was not connected.')).toBeVisible()
  await page.getByRole('button', { name: 'New schedule', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New schedule', exact: true })
  const machine = dialog.getByRole('combobox', { name: /^Machine/ })
  await expect(machine).toBeDisabled()
  await dialog.getByRole('combobox', { name: /^Workflow/ }).click()
  await page.getByRole('option', { name: /Restart the build server/ }).click()
  await expect(machine).toHaveValue('Build server')
  await expect(machine).toHaveAccessibleDescription(/Lab host/)
  await machine.click()
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog.getByRole('combobox', { name: 'Profile' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Create schedule' })).toBeEnabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0)
})
