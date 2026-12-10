import type { Page } from '@playwright/test'

/** A row action: a menu item with a mouse, or a button in the row's action sheet on touch screens. */
export const rowAction = (page: Page, name: string) =>
  page
    .getByRole('menuitem', { name, exact: true })
    .or(page.getByRole('dialog').getByRole('button', { name, exact: true }))
