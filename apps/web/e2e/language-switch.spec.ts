import { expect, test } from '@playwright/test'

// Needs a running stack with a real account: set E2E_USERNAME and E2E_PASSWORD. Without them the
// test is skipped, so no credentials live in the repository.
const username = process.env.E2E_USERNAME
const password = process.env.E2E_PASSWORD

test.describe('language preference', () => {
  test.skip(({ isMobile }) => isMobile, 'The desktop shell and Preferences layout are checked here.')
  test.skip(!username || !password, 'Set E2E_USERNAME and E2E_PASSWORD to run the language smoke test.')

  test('switching to Polski in Preferences translates the shell, a grid and a dialog without changing the URL', async ({
    page
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto('/login')
    await page.getByLabel(/username/i).fill(username!)
    await page.getByLabel(/password/i).fill(password!)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await expect(page).not.toHaveURL(/\/login/)

    await page.goto('/preferences/general')
    const preferencesUrl = page.url()
    const language = page.getByLabel('Language', { exact: true })
    try {
      await language.click()
      await page.getByRole('option', { name: 'Polski', exact: true }).click()

      // Preferences: the label, the page title and the switched select all use Polish.
      await expect(page.getByLabel('Język', { exact: true })).toHaveText(/Polski/)
      await expect(page.getByRole('heading', { name: 'Ogólne', exact: true })).toBeVisible()
      expect(page.url()).toBe(preferencesUrl)

      // Shell: the primary navigation landmark is Polish after the switch.
      await expect(page.getByRole('navigation', { name: 'Nawigacja główna' })).toBeVisible()

      // Grid: the devices grid renders under the translated shell.
      await page.goto('/machines')
      await expect(page.getByRole('link', { name: 'Wszystkie urządzenia', exact: true }).first()).toBeVisible()
      await expect(page.getByRole('table').first()).toBeVisible()

      // Dialog: the API token dialog opens with its Polish title and closes on Escape.
      await page.goto('/preferences/security')
      await page.getByRole('button', { name: 'Wygeneruj token', exact: true }).click()
      const dialog = page.getByRole('dialog', { name: 'Generowanie tokenu API', exact: true })
      await expect(dialog).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    } finally {
      // Leave the shared account in English for other tests.
      await page.goto('/preferences/general')
      await page.getByLabel('Język', { exact: true }).click()
      await page.getByRole('option', { name: 'English', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'General', exact: true })).toBeVisible()
    }
  })
})
