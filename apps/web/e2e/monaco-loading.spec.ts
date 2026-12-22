import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const chunksDirectory = path.join(__dirname, '../.next/static/chunks')

/** The Monaco bundle, found by its built-in command because its name changes with every build. */
const monacoChunks = readdirSync(chunksDirectory).filter(
  name => name.endsWith('.js') && readFileSync(path.join(chunksDirectory, name)).includes('editor.action.quickCommand')
)

const holdMonaco = async (page: Page) => {
  expect(monacoChunks).not.toEqual([])
  const load = Promise.withResolvers<'complete' | 'fail'>()
  await page.route(
    url => monacoChunks.includes(path.posix.basename(url.pathname)),
    async route => {
      await ((await load.promise) === 'fail' ? route.abort() : route.continue())
    }
  )
  return load.resolve
}

test('previews the Dockerfile while Monaco loads, then swaps in place', async ({ page }, testInfo) => {
  const release = await holdMonaco(page)
  try {
    await page.goto('/skeleton-contract-test?editor=builder-custom-idle', { waitUntil: 'domcontentloaded' })
    const surface = page.getByLabel('Dockerfile editor', { exact: true })
    await expect(surface.getByRole('status')).toHaveText('Loading editor…')
    await expect(surface).toHaveAttribute('aria-busy', 'true')
    await expect(surface).toContainText('FROM ')
    await expect(surface.getByRole('textbox')).toHaveCount(0)
    const initialHeight = (await surface.boundingBox())?.height
    await surface.screenshot({ path: testInfo.outputPath('dockerfile-loading.png'), animations: 'disabled' })

    release('complete')
    const monaco = surface.locator('.monaco-editor')
    await expect(monaco).toBeVisible()
    await expect(surface.getByRole('status')).toHaveCount(0)
    await monaco.locator('.view-lines').click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.insertText('\n# draft')
    await expect(monaco.locator('.view-lines')).toContainText('# draft')
    expect((await surface.boundingBox())?.height).toBe(initialHeight)
  } finally {
    release('complete')
  }
})

test('previews workflow YAML immediately and swaps in Monaco', async ({ page, isMobile }) => {
  const release = await holdMonaco(page)
  try {
    await page.goto('/skeleton-contract-test?editor=workflow', { waitUntil: 'domcontentloaded' })
    // The toolbar is server-rendered before its mode controls are interactive.
    await expect(page.locator('[data-workflow-toolbar]')).toHaveCSS('--workflow-toolbar-height', /^[1-9]\d*px$/)
    if (isMobile) {
      await page.getByRole('button', { name: 'More workflow actions' }).click()
      await page.getByRole('menuitemradio', { name: 'YAML', exact: true }).click()
    } else {
      await page.getByRole('radio', { name: 'YAML', exact: true }).click()
    }
    const surface = page.getByLabel('Automation YAML editor', { exact: true })
    await expect(surface.getByRole('status')).toHaveText('Loading editor…')
    await expect(surface).toContainText('apiVersion:')
    release('complete')
    await expect(surface.locator('.monaco-editor')).toBeVisible()
    await expect(surface).not.toHaveAttribute('aria-busy', 'true')
    await expect(surface.getByRole('button', { name: /plain text|advanced editor/i })).toHaveCount(0)
  } finally {
    release('complete')
  }
})

test('edits step YAML in Monaco once it loads', async ({ page, isMobile }) => {
  const release = await holdMonaco(page)
  try {
    await page.goto('/skeleton-contract-test?editor=workflow')
    const step = page.getByRole('button', { name: 'Edit step 2: Wait for a duration', exact: true })
    const inspector = isMobile
      ? page.getByRole('dialog', { name: 'Edit step', exact: true })
      : page.getByRole('region', { name: 'Step configuration', exact: true })
    await expect(async () => {
      if (!isMobile || !(await inspector.isVisible())) await step.click()
      await expect(inspector.getByRole('heading', { name: 'Wait for a duration', exact: true })).toBeVisible({
        timeout: 500
      })
    }).toPass({ timeout: 5_000 })
    await inspector.getByRole('button', { name: 'Edit YAML', exact: true }).click()
    const surface = inspector.getByLabel('Step input YAML editor', { exact: true })
    await expect(surface.getByRole('status')).toHaveText('Loading editor…')
    await expect(surface).toContainText('durationMs: 1000')
    release('complete')
    const lines = surface.locator('.view-lines')
    await expect(lines).toBeVisible()
    await lines.click()
    await expect(surface.locator('.monaco-editor.focused')).toBeVisible()
    // The device profile's user agent decides Monaco's shortcuts (Ctrl on the Windows desktop profile, whatever the
    // host), so select the single input line with keys every platform shares.
    await page.keyboard.press('End')
    await page.keyboard.press('Shift+Home')
    await page.keyboard.insertText('durationMs: 2000')
    await expect(lines).toHaveText('durationMs: 2000')
    await inspector.getByRole('button', { name: 'Edit visually', exact: true }).click()
    await expect(inspector.getByRole('spinbutton', { name: 'Duration (s)' })).toHaveValue('2')
  } finally {
    release('complete')
  }
})

test('falls back to an editable text field when Monaco cannot download', async ({ page }) => {
  const release = await holdMonaco(page)
  try {
    await page.goto('/skeleton-contract-test?editor=builder-custom-idle', { waitUntil: 'domcontentloaded' })
    const surface = page.getByLabel('Dockerfile editor', { exact: true })
    await expect(surface.getByRole('status')).toHaveText('Loading editor…')
    release('fail')
    await expect(surface.getByRole('status')).toContainText('could not load')
    const field = surface.getByRole('textbox', { name: 'Dockerfile', exact: true })
    await expect(field).toHaveValue(/^FROM /)
    await field.fill(`${await field.inputValue()}\n# more edits`)
    await expect(field).toHaveValue(/# more edits$/)
  } finally {
    release('complete')
  }
})
