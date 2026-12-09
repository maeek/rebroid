import { expect, test } from '@playwright/test'

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`search and filters retain their geometry (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await page.goto('/skeleton-contract-test?editor=search-menu-log')
    const results = page.getByTestId('stable-results')
    const resultBounds = await results.boundingBox()
    const filter = page.getByRole('button', { name: /^Filters/ })
    await filter.click()
    const sheet = page.getByRole('dialog', { name: 'Filters' })
    const search = sheet.getByRole('searchbox')
    await expect(sheet).not.toHaveAttribute('data-starting-style', '')
    await sheet.evaluate(node => Promise.all(node.getAnimations().map(animation => animation.finished)))
    const bounds = await search.boundingBox()
    await search.fill('runtime')
    await expect(search).toHaveAttribute('aria-busy', 'true')
    const icon = page.getByTestId('search-field-spinner')
    await expect(icon).toHaveClass(/animate-spin/)
    await expect(icon).toHaveCSS('animation-name', reducedMotion === 'reduce' ? 'none' : 'spin')
    expect(await search.boundingBox()).toEqual(bounds)
    await expect(search).toBeEditable()
    await sheet.getByRole('checkbox', { name: 'Running resources' }).check()
    await sheet.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(filter).toBeFocused()
    await expect(filter).toHaveAccessibleName('Filters (4)')
    await page.getByRole('button', { name: 'Complete search' }).click()
    await expect(results).toHaveText('runtime')
    const summary = page.getByRole('group', { name: 'Active filters' })
    await expect(summary).toContainText('runtime')
    expect((await results.boundingBox())!.y).toBeGreaterThan((await summary.boundingBox())!.y)
    await page.getByRole('button', { name: 'Remove State filter' }).click()
    await expect(filter).toBeFocused()
    await expect(filter).toHaveAccessibleName('Filters (1)')
    await page.getByRole('button', { name: 'Remove Contains text filter' }).click()
    await page.getByRole('button', { name: 'Complete search' }).click()
    await expect(results).toHaveText('All resources')
    await expect(filter).toHaveAccessibleName('Filters')
    expect(await results.boundingBox()).toEqual(resultBounds)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  })

  test(`menus fade without movement and restore keyboard focus (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await page.goto('/skeleton-contract-test?editor=search-menu-log')
    const trigger = page.getByRole('button', { name: 'Resource actions' })
    // Measure once content above the trigger has settled: two reads a frame apart must agree.
    let bounds = await trigger.boundingBox()
    await expect
      .poll(async () => {
        await page.evaluate(() => new Promise(requestAnimationFrame))
        const next = await trigger.boundingBox()
        const same = JSON.stringify(next) === JSON.stringify(bounds)
        bounds = next
        return same
      })
      .toBe(true)
    await trigger.focus()
    await page.keyboard.press('Enter')
    const menu = page.getByRole('menu')
    await expect(menu).toBeVisible()
    await expect(menu).toHaveCSS('transition-property', reducedMotion === 'reduce' ? 'none' : 'opacity, filter, scale')
    await expect(menu).toHaveCSS('transform', 'none')
    await page.keyboard.press('Escape')
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
    expect(await trigger.boundingBox()).toEqual(bounds)
    await page.keyboard.press('Enter')
    await page.getByRole('menuitem', { name: 'Inspect resource' }).focus()
    await page.keyboard.press('Enter')
    await expect(menu).toBeHidden()
    await expect(trigger).toBeFocused()
    const select = page.getByRole('combobox', { name: 'Preview choice' })
    // Document coordinates: Playwright may scroll an option into view before tapping it.
    const documentBox = async () => {
      const box = (await select.boundingBox())!
      return { ...box, y: box.y + (await page.evaluate(() => scrollY)) }
    }
    const selectBounds = await documentBox()
    await select.click()
    const list = page.locator('[data-slot="select-content"]')
    await expect(list).toHaveCSS('transition-duration', reducedMotion === 'reduce' ? '0s' : '0.12s')
    await expect(list).not.toHaveCSS('transform', 'none')
    expect(await list.evaluate(node => new DOMMatrixReadOnly(getComputedStyle(node).transform).isIdentity)).toBe(true)
    await page.getByRole('option', { name: 'Second', exact: true }).click()
    await expect(select).toHaveText('Second')
    await expect(select).toBeFocused()
    expect(await documentBox()).toEqual(selectBounds)
  })

  test(`live logs preserve reading position and resume following (${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await page.goto('/skeleton-contract-test?editor=search-menu-log')
    const output = page.getByLabel('Log output')
    const atBottom = () => output.evaluate(node => node.scrollHeight - node.clientHeight - node.scrollTop)
    await expect.poll(atBottom).toBeLessThan(2)
    await output.evaluate(node => {
      node.scrollTop = 200
      node.dispatchEvent(new Event('scroll'))
    })
    const latest = page.getByRole('button', { name: 'Latest output' })
    await expect(latest).toBeVisible()
    await page.getByRole('button', { name: 'Append output' }).click()
    const bounds = await output.boundingBox()
    expect(await output.evaluate(node => node.scrollTop)).toBe(200)
    const pageScroll = await page.evaluate(() => scrollY)
    await latest.click()
    await expect(latest).toBeHidden()
    await expect(output).toBeFocused()
    await expect.poll(atBottom).toBeLessThan(2)
    expect(await output.boundingBox()).toEqual(bounds)
    expect(await page.evaluate(() => scrollY)).toBe(pageScroll)
    await page.getByRole('button', { name: 'Append output' }).click()
    await expect.poll(atBottom).toBeLessThan(2)
    await page.screenshot({
      path: `/tmp/rebroid-follow-${test.info().project.name}-${reducedMotion}.png`,
      fullPage: true
    })
  })
}
