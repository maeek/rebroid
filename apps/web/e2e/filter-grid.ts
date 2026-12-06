import { expect, type Page } from '@playwright/test'

export async function filterGrid(page: Page, text: string) {
  await page.getByRole('button', { name: /^Filters?( |$)/ }).click()
  const sheet = page.getByRole('dialog').filter({ has: page.getByRole('searchbox') })
  await sheet.getByRole('searchbox').fill(text)
  await sheet.getByRole('button', { name: 'Done' }).click()
  await expect(sheet).toBeHidden()
}
