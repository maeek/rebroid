import { expect, test } from '@playwright/test'
import { inventoryLabels } from '../src/shared/model/applications/inventory-labels'

for (const [kind, titles] of [
  ['user', ['Identity', 'Password', 'Account status', 'Appearance']],
  ['group', ['Group details', 'Notes']]
] as const) {
  test(`${kind} editor sections preserve loading geometry and drafts`, async ({ page }) => {
    for (const width of [390, 768, 1440, 2048]) {
      await page.setViewportSize({ width, height: 1100 })
      const geometry = async () =>
        page.locator('[role="tabpanel"]:not([hidden]) [data-surface="editor"]').evaluateAll(sections => {
          const origin = sections[0].getBoundingClientRect().y
          return sections.map(section => {
            const { x, y, width: sectionWidth, height } = section.getBoundingClientRect()
            return { x, y: y - origin, width: sectionWidth, height }
          })
        })
      await page.goto(`/skeleton-contract-test?editor=${kind}-loading`)
      await expect(page.getByRole('heading', { name: titles[0], exact: true })).toBeVisible()
      const loading = await geometry()
      await page.getByRole('tab', { name: 'Quotas', exact: true }).click()
      const quotaLoading = await geometry()
      await page.goto(`/skeleton-contract-test?editor=${kind}`)
      await expect(page.getByRole('heading', { name: titles[0], exact: true })).toBeVisible()
      expect(await geometry()).toEqual(loading)
      for (const title of titles) {
        const section = page.getByRole('region', { name: title, exact: true })
        await expect(section).toHaveAttribute('data-surface', 'editor')
        await expect(section.locator('[data-surface="editor"]')).toHaveCount(0)
      }
      const field = page.getByRole('textbox', { name: kind === 'user' ? /^Username/ : 'Description' })
      const savedValue = await field.inputValue()
      await field.fill('Unsaved section draft')
      await page.getByRole('tab', { name: 'Permissions' }).click()
      await expect(page.getByRole('heading', { name: 'Permissions', exact: true })).toHaveCount(0)
      await expect(page.getByRole('region', { name: 'Quotas', exact: true })).toHaveCount(0)
      await page.getByRole('tab', { name: 'Quotas', exact: true }).click()
      expect(await geometry()).toEqual(quotaLoading)
      const quotas = page.getByRole('region', { name: 'Quotas', exact: true })
      await expect(quotas.getByRole('heading', { name: 'Quotas', exact: true })).toHaveCount(0)
      await expect(quotas).toContainText(
        kind === 'user'
          ? 'Effective limits from the selected groups.'
          : 'Resource limits for applications and sessions.'
      )
      await expect(quotas).toHaveAttribute('data-surface', 'editor')
      await expect(quotas.locator('[data-surface="editor"]')).toHaveCount(0)
      await page.getByRole('tab', { name: kind === 'user' ? 'Account' : 'Details', exact: true }).click()
      await expect(field).toHaveValue('Unsaved section draft')
      await field.fill(savedValue)
      for (const theme of ['light', 'dark', 'oled']) {
        await page.evaluate(value => {
          document.documentElement.className = value
        }, theme)
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
        if (width === 390 || width === 1440) {
          await page.screenshot({
            path: `/tmp/rebroid-${kind}-sections-${width}-${theme}-${test.info().project.name}.png`,
            fullPage: true,
            animations: 'disabled'
          })
        }
      }
    }
  })
}

const withoutHeight = ({ x, y, width }: { x: number; y: number; width: number }) => ({ x, y, width })

const settingsSectionBoxes = (page: import('@playwright/test').Page) =>
  page.locator('[data-slot="settings-section"]').evaluateAll(sections =>
    sections.map(section => {
      const rect = section.getBoundingClientRect()
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    })
  )

test('console defaults use settings rows and preserve loading geometry', async ({ page }) => {
  for (const width of [390, 768, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1100 })
    await page.goto('/skeleton-contract-test?editor=console-defaults-loading')
    const loading = await settingsSectionBoxes(page)
    await page.goto('/skeleton-contract-test?editor=console-defaults')
    const ready = await settingsSectionBoxes(page)
    expect(ready.map(withoutHeight)).toEqual(loading.map(withoutHeight))
    const refresh = page.getByRole('spinbutton', { name: 'List refresh interval' })
    await expect(refresh).toHaveAccessibleDescription('Shorter intervals add load on the orchestrator. seconds')
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0)
    const bitrate = page.getByRole('spinbutton', { name: 'Bitrate' })
    const savedBitrate = await bitrate.inputValue()
    await bitrate.fill('12')
    await expect(bitrate).toBeFocused()
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toContainText('1 unsaved change')
    await bitrate.fill(savedBitrate)
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0)
    await page.getByRole('radio', { name: 'Balanced' }).click()
    await expect(bitrate).toHaveValue('3')
    // Leave the page clean so the unsaved-changes guard doesn't hold the next navigation.
    await page.getByRole('region', { name: 'Unsaved changes' }).getByRole('button', { name: 'Discard' }).click()
    await expect(page.getByRole('region', { name: 'Unsaved changes' })).toHaveCount(0)
    if (width >= 1440) {
      const label = (await page.locator('label', { hasText: 'Bitrate' }).boundingBox())!
      const input = (await bitrate.boundingBox())!
      expect(input.x).toBeGreaterThan(label.x + label.width)
    }
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({
        path: `/tmp/rebroid-general-fields-${width}-${theme}-${test.info().project.name}.png`,
        fullPage: true,
        animations: 'disabled'
      })
    }
  }
})

for (const width of [390, 768, 1440, 2048]) {
  test(`standard editor stays bounded at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test')
    const editor = page.locator('[data-editor]')
    const before = await editor.boundingBox()
    expect(before?.width).toBeLessThanOrEqual(896)
    const name = page.getByLabel('Editor name')
    expect((await name.boundingBox())?.width).toBeLessThanOrEqual(before!.width)
    await page.getByRole('button', { name: 'Toggle state' }).click()
    const after = await editor.boundingBox()
    expect(after?.width).toBe(before?.width)
    expect(after?.x).toBe(before?.x)
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
      await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible()
      await page.screenshot({ path: `/tmp/rebroid-editor-${width}-${theme}.png` })
    }
    const advanced = page.getByRole('button', { name: 'Advanced limits' })
    await advanced.click()
    const memory = page.getByRole('spinbutton', { name: 'Memory', exact: true })
    await expect(memory).toBeVisible()
    expect((await memory.boundingBox())?.width).toBeLessThanOrEqual(192)
    await advanced.click()
    await expect(advanced).toHaveAttribute('aria-expanded', 'false')
  })
}

test('real create form starts with name and uses a normal page header', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/skeleton-contract-test?editor=app')
  await expect(page.getByRole('heading', { name: inventoryLabels.create, exact: true })).toBeVisible()
  await expect(page.getByRole('textbox').first()).toHaveAccessibleName(/Name/)
  for (const theme of ['light', 'dark', 'oled']) {
    await page.evaluate(value => {
      document.documentElement.className = value
    }, theme)
    await page.screenshot({ path: test.info().outputPath(`rebroid-create-${theme}.png`) })
  }
  await page.setViewportSize({ width: 1440, height: 720 })
  await page.evaluate(() => scrollTo(0, 400))
  await expect(page.getByRole('heading', { name: inventoryLabels.create, exact: true })).not.toBeInViewport()
  await page.screenshot({ path: test.info().outputPath('rebroid-create-scrolled.png') })
})

test('create app gives the phone bar to navigation until the form is edited, then keeps its action there', async ({
  page,
  isMobile
}) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 })
    for (const loading of [true, false]) {
      await page.goto(`/skeleton-contract-test?editor=app${loading ? '-loading' : ''}`)
      const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb' })
      await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText(inventoryLabels.create)
      const submit = page.locator('button[type="submit"]')
      await expect(submit).toHaveCount(1)
      // A blank form leaves the bottom of the screen to the mobile navigation.
      await expect(submit).toBeHidden()
    }
    await page.getByRole('textbox', { name: /Name/ }).fill('Tablet')
    const submit = page.locator('button[type="submit"]')
    await expect(submit).toBeVisible()
    await expect(submit).toBeEnabled()
    // The bar's content slides in over the navigation; measure where it settles.
    await page
      .getByRole('complementary', { name: 'New device summary' })
      .evaluate(node => Promise.all(node.getAnimations({ subtree: true }).map(animation => animation.finished)))
    const action = (await submit.boundingBox())!
    expect(action.y + action.height).toBeLessThanOrEqual(900)
    expect(action.y).toBeGreaterThan(900 / 2)
    expect(action.x + action.width).toBeLessThanOrEqual(width - 16)
    expect(action.height).toBeGreaterThanOrEqual(isMobile ? 44 : 32)
    expect(await submit.evaluate(button => (button as HTMLButtonElement).form instanceof HTMLFormElement)).toBe(true)
  }
})

test('phone editors reserve the top-right primary action while loading', async ({ page }) => {
  for (const [editor, label] of [
    ['user', 'Save User'],
    ['group', 'Save Group'],
    ['builder-gapps', 'Build image'],
    ['builder-custom', 'Build image']
  ]) {
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      const boxes = []
      for (const loading of [false, true]) {
        await page.goto(`/skeleton-contract-test?editor=${editor}${loading ? '-loading' : ''}`)
        const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb' })
        await expect(breadcrumb.locator('[aria-current="page"]')).toBeVisible()
        const heading = page.getByRole('heading', { level: 1 })
        await expect(heading).toHaveCount(1)
        const action = page.getByRole('button', { name: label, exact: true })
        await expect(action).toBeVisible()
        if (loading) await expect(action).toBeDisabled()
        const nav = (await breadcrumb.boundingBox())!
        const save = (await action.boundingBox())!
        const title = (await heading.boundingBox())!
        if (width < 640) {
          expect(title.width).toBeLessThanOrEqual(1)
          expect(save.y + save.height / 2).toBeCloseTo(nav.y + nav.height / 2)
          expect(save.x + save.width).toBeCloseTo(width - 16)
          expect(save.height).toBe(36)
          boxes.push({ top: save.y - nav.y, width: save.width })
        } else {
          expect(title.width).toBeGreaterThan(1)
          expect(save.y).toBeGreaterThan(nav.y)
        }
      }
      if (width < 640) {
        expect(boxes[0].top, editor).toBeCloseTo(boxes[1].top)
        expect(Math.abs(boxes[0].width - boxes[1].width), editor).toBeLessThanOrEqual(1)
      }
    }
  }
})

const createFormGeometry = (page: import('@playwright/test').Page) =>
  page.evaluate(() => {
    const box = (element: Element | null | undefined) => {
      if (!element) return null
      const { x, y, width, height } = element.getBoundingClientRect()
      return { x, y, width, height }
    }
    const button = (label: string) =>
      [...document.querySelectorAll('button')].find(node => node.textContent?.trim().startsWith(label))
    return {
      sections: [...document.querySelectorAll('[data-slot="settings-section"]')].map(box),
      icon: box(button('Change icon')),
      upload: box(button('Upload file')),
      library: box(button('Choose from library'))
    }
  })

test('create editor groups fields in settings sections and keeps loading geometry', async ({ page, isMobile }) => {
  for (const width of [320, 390, 768, 1024, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1100 })
    await page.goto('/skeleton-contract-test?editor=app')
    await page.evaluate(() => document.fonts.ready.then(() => undefined))
    for (const title of ['Device', 'App', 'Android environment']) {
      const section = page.getByRole('region', { name: title, exact: true })
      await expect(section).toBeVisible()
      await expect(section).toHaveAttribute('data-slot', 'settings-section')
      expect(
        await section.evaluate(node =>
          [...node.children].some(child => parseFloat(getComputedStyle(child).borderRadius) > 0)
        )
      ).toBe(true)
    }
    const ready = await createFormGeometry(page)
    const upload = ready.upload!
    const library = ready.library!
    if (width >= 390) {
      expect(library.y).toBe(upload.y)
      expect(library.x).toBeGreaterThan(upload.x + upload.width)
    }
    if (isMobile) {
      expect(upload.height).toBeGreaterThanOrEqual(44)
      expect(library.height).toBeGreaterThanOrEqual(44)
    }
    const preview = page.locator('[data-slot="device-preview"]').first()
    await expect(preview).toHaveAttribute('data-device-orientation', 'portrait')
    const environment = page.getByRole('region', { name: 'Android environment', exact: true })
    await expect(environment.getByRole('radio', { name: 'Phone', exact: true })).toBeChecked()
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({
        path: test.info().outputPath(`rebroid-editor-widths-${width}-${theme}-${test.info().project.name}.png`),
        animations: 'disabled'
      })
    }
    // Networking folds away until changed, so its choice is read once the collapsed layout has been measured.
    await environment.getByRole('button', { name: 'Change networking' }).click()
    await expect(environment.getByRole('radio', { name: 'Approved destinations only', exact: true })).toBeChecked()
    await page.goto('/skeleton-contract-test?editor=app-loading')
    await expect(page.getByRole('region', { name: 'Device', exact: true })).toBeVisible()
    expect(await createFormGeometry(page)).toEqual(ready)
  }
})

test('runtime settings use one save bar and keep Docker cleanup out of the form', async ({ page }) => {
  const saveBar = page.getByRole('region', { name: 'Unsaved changes' })
  const save = saveBar.getByRole('button', { name: 'Save changes', exact: true })
  const discard = saveBar.getByRole('button', { name: 'Discard', exact: true })
  for (const width of [390, 768, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1100 })
    await page.goto('/skeleton-contract-test?editor=runtime')
    const rendering = page.getByRole('region', { name: 'Rendering', exact: true })
    const lifecycle = page.getByRole('region', { name: 'Lifecycle', exact: true })
    const defaultImage = await page.getByRole('combobox', { name: 'Default image', exact: true }).boundingBox()
    const imageRegistry = await page.getByRole('textbox', { name: 'Image registry' }).boundingBox()
    expect(defaultImage!.x).toBe(imageRegistry!.x)
    expect(defaultImage!.width).toBe(imageRegistry!.width)
    await expect(saveBar).toHaveCount(0)
    const stopCleanup = lifecycle.getByRole('switch', { name: 'Free Docker resources when an app stops' })
    await expect(stopCleanup).not.toBeChecked()
    await stopCleanup.check()
    await expect(save).toBeEnabled()
    await expect(save).toBeInViewport()
    await discard.click()
    await expect(stopCleanup).not.toBeChecked()
    await expect(saveBar).toHaveCount(0)
    await expect(rendering.getByRole('radio', { name: 'Software' })).toBeChecked()
    await expect(page.getByRole('region', { name: 'Connection', exact: true })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Clean up/ })).toHaveCount(0)
    await expect(
      page.getByRole('region', { name: 'Docker cleanup' }).getByRole('link', { name: 'Open maintenance tasks' })
    ).toHaveAttribute('href', '/platform/scheduler')
    const numeric = page.getByRole('spinbutton', { name: 'Stop inactive apps after' })
    const input = await numeric.boundingBox()
    const unit = await lifecycle.getByText('minutes', { exact: true }).boundingBox()
    expect(unit!.x - (input!.x + input!.width)).toBeLessThanOrEqual(12)
    await expect(numeric).toHaveValue('15')
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
      await page.screenshot({
        path: `/tmp/rebroid-runtime-${width}-${theme}-${test.info().project.name}.png`,
        fullPage: true,
        animations: 'disabled'
      })
    }
    const registry = page.getByRole('textbox', { name: 'Image registry' })
    await rendering.getByRole('radio', { name: 'Host GPU' }).click()
    const device = rendering.getByRole('textbox', { name: /GPU render device/ })
    await expect(device).toBeVisible()
    await expect(save).toBeDisabled()
    await device.fill('/dev/dri/renderD128')
    await expect(save).toBeEnabled()
    await discard.click()
    await expect(device).toHaveCount(0)
    await registry.fill('registry.example:5000')
    await expect(save).toBeEnabled()
    await discard.click()
    await expect(registry).toHaveValue('')
    const uploadLimit = page.getByRole('spinbutton', { name: 'Max APK size' })
    await uploadLimit.fill('0')
    await save.click()
    expect(await uploadLimit.evaluate(node => (node as HTMLInputElement).validity.rangeUnderflow)).toBe(true)
    await expect(save).toBeEnabled()
    await uploadLimit.fill('256')
    await save.click()
    await expect(saveBar).toHaveCount(0)
  }
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.goto('/skeleton-contract-test?editor=runtime-loading')
  const loading = await settingsSectionBoxes(page)
  await expect(page.getByRole('radio')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Restore defaults…' })).toBeDisabled()
  await page.goto('/skeleton-contract-test?editor=runtime')
  const ready = await settingsSectionBoxes(page)
  expect(ready.map(withoutHeight)).toEqual(loading.map(withoutHeight))
})

test('name and Change icon share a row beside the field label', async ({ page }) => {
  for (const width of [390, 2048]) {
    await page.setViewportSize({ width, height: 1184 })
    await page.goto('/skeleton-contract-test?editor=app')
    const input = (await page.getByRole('textbox', { name: /Name/ }).boundingBox())!
    const icon = (await page.getByRole('button', { name: 'Change icon', exact: true }).boundingBox())!
    const label = (await page.locator('label', { hasText: 'Name' }).first().boundingBox())!
    expect(icon.x).toBeGreaterThan(input.x + input.width)
    expect(icon.y + icon.height / 2).toBeCloseTo(input.y + input.height / 2, 0)
    if (width >= 1024) expect(input.x).toBeGreaterThan(label.x + label.width)
    else expect(input.y).toBeGreaterThan(label.y + label.height)
  }
})

test('display and network choices keep readable summaries and drafts', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=app')
  const environment = page.getByRole('region', { name: 'Android environment', exact: true })
  const preview = page.locator('[data-slot="device-preview"]').first()
  const screenSize = environment.getByRole('combobox', { name: 'Screen size' })
  await expect(screenSize).toContainText('Modern phone')
  await expect(preview).toHaveAttribute('data-device-orientation', 'portrait')
  await screenSize.click()
  await page.getByRole('option', { name: /Tall phone/ }).click()
  await expect(screenSize).toContainText('Tall phone')
  await environment.getByRole('radio', { name: 'Custom', exact: true }).click()
  const customWidth = environment.getByRole('spinbutton', { name: 'Width', exact: true })
  await customWidth.fill('3000')
  await environment.getByRole('spinbutton', { name: 'Height', exact: true }).fill('2160')
  await expect(environment.getByText(/3000 × 2160 px/)).toBeVisible()
  await expect(preview).toHaveAttribute('data-device-orientation', 'landscape')
  await environment.getByRole('button', { name: 'Change networking' }).click()
  const destinations = environment.getByRole('textbox', { name: 'Add IPv4 destination' })
  await destinations.fill('203.0.113.10')
  await environment.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(environment.getByText('203.0.113.10/32', { exact: true })).toBeVisible()
  await environment.getByRole('radio', { name: 'Unrestricted', exact: true }).click()
  await expect(destinations).toHaveCount(0)
  await environment.getByRole('radio', { name: 'Approved destinations only', exact: true }).click()
  await expect(environment.getByText('203.0.113.10/32', { exact: true })).toBeVisible()
})

for (const editor of ['user', 'group']) {
  test(`${editor} uses rounded sections and labels above controls`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1100 })
    await page.goto(`/skeleton-contract-test?editor=${editor}`)
    const card = page.locator('[data-surface="editor"]').first()
    await expect(card).toBeVisible()
    expect(await card.evaluate(node => parseFloat(getComputedStyle(node).borderRadius))).toBeGreaterThan(0)
    const field = card
      .locator('[data-editor-field]')
      .filter({ has: page.getByRole('textbox') })
      .first()
    const label = await field.locator('label').first().boundingBox()
    const input = await field.getByRole('textbox').first().boundingBox()
    expect(input!.y).toBeGreaterThan(label!.y + label!.height)
    expect(input!.x).toBe(label!.x)
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      await page.screenshot({
        path: test.info().outputPath(`rebroid-section-${editor}-${theme}-${test.info().project.name}.png`),
        animations: 'disabled'
      })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    }
    await page.setViewportSize({ width: 390, height: 1000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  })
}

test('settings sections share one full-width column', async ({ page }) => {
  for (const width of [390, 768, 1024, 1440, 2048]) {
    await page.setViewportSize({ width, height: 1100 })
    await page.goto('/skeleton-contract-test?editor=runtime')
    const sections = await settingsSectionBoxes(page)
    expect(sections).toHaveLength(6)
    for (const section of sections) {
      expect(section.x).toBe(sections[0].x)
      expect(section.width).toBe(sections[0].width)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
  }
})
