import { expect, test, type Page } from '@playwright/test'

const holdMonaco = async (page: Page) => {
  const load = Promise.withResolvers<'complete' | 'fail'>()
  await page.route('**/_next/static/chunks/*.js', async route => {
    const response = await route.fetch()
    // Identify the Monaco bundle by its built-in command, independent of the build hash.
    if ((await response.body()).includes('editor.action.quickCommand')) {
      if ((await load.promise) === 'fail') {
        await route.abort()
        return
      }
    }
    await route.fulfill({ response })
  })
  return load.resolve
}

test('keeps Dockerfile editing and the selection through a slow Monaco load', async ({ page }, testInfo) => {
  const release = await holdMonaco(page)
  try {
    await page.goto('/skeleton-contract-test?editor=builder-custom-idle', { waitUntil: 'domcontentloaded' })
    const surface = page.getByLabel('Dockerfile editor', { exact: true })
    const field = surface.getByRole('textbox', { name: 'Dockerfile', exact: true })
    await expect(surface.getByRole('status')).toHaveText('Loading editor…')
    await expect(field).toHaveValue(/^FROM /)
    await expect(field).toBeEditable()
    const initialHeight = (await surface.boundingBox())?.height
    await surface.screenshot({ path: testInfo.outputPath('dockerfile-loading.png'), animations: 'disabled' })
    const draft = `${await field.inputValue()}\n# draft on slow connection`
    await field.fill(draft)
    await field.evaluate((node: HTMLTextAreaElement) => {
      const start = node.value.lastIndexOf('slow')
      node.setSelectionRange(start, start + 'slow'.length)
    })

    release('complete')
    const upgrade = surface.getByRole('button', { name: 'Use advanced editor' })
    await expect(upgrade).toBeVisible()
    await expect(field).toBeFocused()
    await expect(field).toHaveValue(draft)
    await upgrade.click()
    const monaco = surface.locator('.monaco-editor')
    await expect(monaco).toBeVisible()
    await page.keyboard.insertText('fast')
    await expect(monaco.locator('.view-lines')).toContainText('# draft on fast connection')
    expect((await surface.boundingBox())?.height).toBe(initialHeight)
  } finally {
    release('complete')
  }
})

test('shows workflow YAML immediately and upgrades an untouched editor', async ({ page, isMobile }) => {
  const release = await holdMonaco(page)
  try {
    await page.goto('/skeleton-contract-test?editor=workflow', { waitUntil: 'domcontentloaded' })
    // The toolbar is server-rendered before its mode controls are interactive.
    await expect(page.locator('[data-workflow-toolbar]')).toHaveCSS('--workflow-toolbar-height', /^[1-9]\d*px$/)
    if (isMobile) {
      await page.getByRole('button', { name: 'More workflow actions' }).click()
      await page.getByRole('menuitemradio', { name: 'YAML', exact: true }).click()
    } else {
      await page.getByRole('button', { name: 'YAML', exact: true }).click()
    }
    const surface = page.getByLabel('Automation YAML editor', { exact: true })
    await expect(surface.getByRole('status')).toHaveText('Loading editor…')
    await expect(surface.getByRole('textbox', { name: 'Automation YAML', exact: true })).toHaveValue(/apiVersion:/)
    release('complete')
    await expect(surface.locator('.monaco-editor')).toBeVisible()
    await expect(surface.getByRole('status')).toHaveText('Advanced editor')
  } finally {
    release('complete')
  }
})

test('keeps step YAML edits while Monaco is loading', async ({ page, isMobile }) => {
  const release = await holdMonaco(page)
  try {
    await page.goto('/skeleton-contract-test?editor=workflow')
    const step = page.getByRole('button', { name: 'Edit step 2: Wait for a duration', exact: true })
    const inspector = isMobile
      ? page.getByRole('dialog', { name: 'Edit step', exact: true })
      : page.getByRole('complementary', { name: 'Step configuration', exact: true })
    await expect(async () => {
      if (!isMobile || !(await inspector.isVisible())) await step.click()
      await expect(inspector.getByRole('heading', { name: 'Wait for a duration', exact: true })).toBeVisible({
        timeout: 500
      })
    }).toPass({ timeout: 5_000 })
    await inspector.getByRole('button', { name: 'Edit YAML', exact: true }).click()
    const surface = inspector.getByLabel('Step input YAML editor', { exact: true })
    const field = surface.getByRole('textbox', { name: 'Step input YAML', exact: true })
    await expect(surface.getByRole('status')).toHaveText('Loading editor…')
    await expect(field).toHaveValue('durationMs: 1000')
    await field.fill('durationMs: 2000')
    release('complete')
    await surface.getByRole('button', { name: 'Use advanced editor' }).click()
    await expect(surface.locator('.view-lines')).toContainText('2000')
    await inspector.getByRole('button', { name: 'Edit visually', exact: true }).click()
    await expect(inspector.getByRole('spinbutton', { name: 'Duration (s)' })).toHaveValue('2')
  } finally {
    release('complete')
  }
})

test('keeps edits and focus when Monaco cannot download', async ({ page }) => {
  const release = await holdMonaco(page)
  try {
    await page.goto('/skeleton-contract-test?editor=builder-custom-idle', { waitUntil: 'domcontentloaded' })
    const surface = page.getByLabel('Dockerfile editor', { exact: true })
    const field = surface.getByRole('textbox', { name: 'Dockerfile', exact: true })
    await expect(surface.getByRole('status')).toHaveText('Loading editor…')
    await expect(field).toBeEditable()
    const draft = `${await field.inputValue()}\n# still editing`
    await field.fill(draft)
    await expect(field).toHaveValue(draft)
    release('fail')
    await expect(surface.getByRole('status')).toHaveText('Advanced editor unavailable · Plain text')
    await expect(field).toBeFocused()
    await expect(field).toHaveValue(draft)
    await field.fill(`${draft}\n# more edits`)
    await expect(field).toHaveValue(/# more edits$/)
  } finally {
    release('complete')
  }
})
