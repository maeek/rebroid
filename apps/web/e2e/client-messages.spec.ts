import { expect, test } from '@playwright/test'

// Text of pages that sign-in never shows, so it can only be in the HTML when a whole catalogue is.
const otherPages = { en: 'The libvirt socket was not found.', pl: 'Nie znaleziono gniazda libvirt.' }
const missing = {
  en: 'Enter your username and password.',
  pl: 'Wpisz nazwę użytkownika i hasło.'
}
const submit = { en: 'Sign in', pl: 'Zaloguj się' }

for (const locale of ['en', 'pl'] as const) {
  test(`the ${locale} messages come from a cached file and not from the page`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'rebroid-locale', value: locale, url: baseURL! }])
    const scripts: Array<Promise<{ url: string; text: string; caching: string | undefined }>> = []
    page.on('response', response => {
      if (!/\.js(\?|$)/.test(response.url())) return
      scripts.push(
        response.text().then(text => ({ url: response.url(), text, caching: response.headers()['cache-control'] }))
      )
    })
    const html = await (await page.goto('/login'))!.text()
    // Compared as booleans, so a failure does not print the whole page.
    expect(html.includes(submit[locale])).toBe(true)
    expect(html.includes(otherPages[locale])).toBe(false)

    // A message that only the browser needs proves that the page took over with its messages.
    await page.getByRole('main').getByRole('button', { name: submit[locale], exact: true }).click()
    await expect(page.getByRole('main').getByRole('alert')).toContainText(missing[locale])

    const catalogs = (await Promise.all(scripts)).filter(({ text }) =>
      Object.values(otherPages).some(message => text.includes(message))
    )
    expect(catalogs).toHaveLength(1)
    expect(catalogs[0].text.includes(otherPages[locale])).toBe(true)
    expect(catalogs[0].caching).toContain('immutable')
    // The HTML names the file, so the browser asks for it before any script has run.
    expect(html.includes(new URL(catalogs[0].url).pathname)).toBe(true)
  })
}
