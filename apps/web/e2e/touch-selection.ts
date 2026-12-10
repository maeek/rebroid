import type { Locator, Page } from '@playwright/test'

const isTouch = (page: Page) => page.evaluate(() => matchMedia('(pointer: coarse)').matches)

/** On touch screens, grid checkboxes appear only after Select; a mouse sees them straight away. */
export const startSelecting = async (page: Page, scope: Page | Locator = page) => {
  if (!(await isTouch(page))) return
  await scope
    .locator('[data-slot="data-grid-touch-selection"]')
    .getByRole('button', { name: 'Select', exact: true })
    .click()
}

/** Leaves touch selection mode, clearing any selection. */
export const stopSelecting = async (page: Page, scope: Page | Locator = page) => {
  if (!(await isTouch(page))) return
  await scope
    .locator('[data-slot="data-grid-touch-selection"]')
    .getByRole('button', { name: 'Done', exact: true })
    .click()
}
