import { expect, type Page } from '@playwright/test'
import { test } from './test'

const widths = [390, 768, 1440, 2048]

const workflowCanvas = (page: Page) => page.getByRole('region', { name: 'Workflow canvas' })

test('declares a workflow input at a step field and reuses it by name', async ({ page, isMobile }, testInfo) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1440, height: isMobile ? 844 : 900 })
  await page.goto('/skeleton-contract-test?editor=workflow')
  const canvas = workflowCanvas(page)
  await canvas.getByRole('button', { name: 'Edit step 3: Write to run log' }).click()
  const inspector = isMobile
    ? page.getByRole('dialog', { name: 'Edit step', exact: true })
    : page.getByRole('region', { name: 'Step configuration' })
  const message = inspector.getByRole('textbox', { name: 'Message' })
  await message.fill('Fixed message')
  const picker = inspector.getByRole('button', { name: 'Insert value: Message' })
  if (isMobile) await page.setViewportSize({ width: 320, height: 720 })
  await picker.click()
  await page.getByRole('button', { name: 'Add workflow input', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Add workflow input' })
  if (isMobile) {
    const box = (await dialog.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
  }
  await dialog.getByRole('textbox', { name: 'Input key' }).fill('releaseName')
  await dialog.getByRole('textbox', { name: 'Default value' }).fill('staging')
  await dialog.getByRole('button', { name: 'Add input' }).click()
  const source = inspector.getByRole('button', { name: 'Change source for Message' })
  await expect(source).toBeFocused()
  await expect(inspector.getByText('releaseName', { exact: true })).toBeVisible()
  await inspector.getByRole('button', { name: 'Use a fixed value for Message' }).click()
  await expect(message).toHaveValue('Fixed message')
  // The new input is a chip under the field: one tap binds it, the unlink button restores the fixed value.
  await inspector.getByRole('button', { name: 'Use input releaseName for Message' }).click()
  await expect(inspector.getByRole('button', { name: 'Change source for Message' })).toBeVisible()
  await inspector.getByRole('button', { name: 'Use a fixed value for Message' }).click()
  await expect(message).toHaveValue('Fixed message')
  if (isMobile) await page.setViewportSize({ width: 390, height: 844 })
  await picker.click()
  const search = page.getByRole('combobox', { name: 'Search sources for Message' })
  await search.fill('releaseName')
  await page.screenshot({ path: testInfo.outputPath('variable-picker.png'), animations: 'disabled' })
  await search.press('ArrowDown')
  await search.press('Enter')
  await expect(inspector.getByText('releaseName', { exact: true })).toBeVisible()
  if (isMobile) await inspector.getByRole('button', { name: 'Close inspector' }).click()
  await expect(canvas.getByText('Uses workflow input → releaseName')).toBeVisible()
  // The workflow's inputs live on its Start node.
  await canvas.getByRole('button', { name: 'Edit how the workflow starts and its inputs' }).click()
  const inputs = page.getByRole('region', { name: 'Workflow inputs' })
  await expect(inputs.getByRole('button', { name: 'Edit input releaseName' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(isMobile ? 390 : 1440)
  await page.screenshot({ path: testInfo.outputPath('workflow-inputs.png'), animations: 'disabled' })
})

test('chooses a device for a saved workflow before visiting its run form', async ({ page, isMobile }, testInfo) => {
  await page.setViewportSize({ width: isMobile ? 320 : 1440, height: isMobile ? 720 : 900 })
  await page.route('**/api/bff/automations/run-targets?*', route =>
    route.fulfill({
      json: {
        ok: true,
        requestId: 'preview',
        data: {
          workflows: [
            {
              id: 'preview-workflow',
              name: 'Daily inventory check',
              machineInputs: [{ key: 'machine', type: 'android' }]
            }
          ],
          targets: [{ kind: 'external', id: 'preview-device', name: 'Shop phone' }],
          missing: {}
        }
      }
    })
  )
  await page.goto('/skeleton-contract-test?editor=workflow')
  const launch = page.getByRole('button', { name: 'Run', exact: true })
  await expect(launch).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(isMobile ? 320 : 1440)
  await launch.click()
  const dialog = page.getByRole('dialog', { name: 'Run workflow' })
  await expect(dialog.getByRole('button', { name: 'Review run' })).toBeDisabled()
  await dialog.getByRole('combobox', { name: /Machine/ }).click()
  await page.getByRole('option', { name: 'Shop phone' }).click()
  await expect(dialog.getByRole('button', { name: 'Review run' })).toBeEnabled()
  await dialog.screenshot({ path: testInfo.outputPath('run-on-device.png') })
  const request = page.waitForRequest(req => {
    const url = new URL(req.url())
    return (
      url.pathname === '/machines/external/preview-device/workflows' &&
      url.searchParams.get('launchWorkflow') === 'preview-workflow'
    )
  })
  await dialog.getByRole('button', { name: 'Review run' }).click()
  await request
})

test('runs a virtual machine workflow on the machines of its type only', async ({ page, isMobile }) => {
  const width = isMobile ? 390 : 1440
  await page.setViewportSize({ width, height: 844 })
  const machine = { kind: 'virtual-machine', hostId: 'lab', icon: null }
  await page.route('**/api/bff/automations/run-targets?*', route =>
    route.fulfill({
      json: {
        ok: true,
        requestId: 'preview',
        data: {
          workflows: [
            {
              id: 'preview-workflow',
              name: 'Daily inventory check',
              machineInputs: [{ key: 'machine', type: 'virtual-machine' }]
            }
          ],
          targets: [
            { kind: 'managed', id: 'phone', name: 'Shop phone' },
            { ...machine, id: 'build', name: 'Build server' },
            { ...machine, id: 'import', name: 'Old import', unowned: true }
          ],
          missing: {}
        }
      }
    })
  )
  await page.goto('/skeleton-contract-test?editor=workflow')
  await page.getByRole('button', { name: 'Run', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Run workflow' })
  await dialog.getByRole('combobox', { name: /Machine/ }).click()
  await expect(page.getByRole('option', { name: /Build server/ })).toBeVisible()
  await expect(page.getByRole('option', { name: /Shop phone/ })).toHaveCount(0)
  await expect(page.getByRole('option', { name: /Old import.*This machine has no owner/ })).toBeDisabled()
  await page.getByRole('option', { name: /Build server/ }).click()
  await expect(dialog.getByRole('button', { name: 'Run', exact: true })).toBeEnabled()
  await expect(dialog.getByRole('link', { name: 'Set an owner' })).toHaveAttribute(
    'href',
    '/admin/virtual-machines/machines'
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
})

test('names the steps that do not work on the type, beside the open panels', async ({ page, isMobile }) => {
  test.skip(isMobile, 'The panels float beside the canvas on desktop only.')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=workflow-shell&state=unsupported-step')
  await page.getByRole('button', { name: 'Edit step 4: Start machine' }).click()
  const notice = page.getByRole('alert').filter({ hasText: 'These steps do not work on Android' })
  await expect(notice).toContainText('Start machine')
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled()
  const box = (await notice.boundingBox())!
  const library = (await page.getByRole('region', { name: 'Step library' }).boundingBox())!
  const inspector = (await page.getByRole('region', { name: 'Step configuration' }).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(library.x + library.width)
  expect(box.x + box.width).toBeLessThanOrEqual(inspector.x)
})

test('workflow workspace remains readable across widths and themes', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=workflow')
    await expect(page.getByRole('heading', { name: 'Daily inventory check' })).toBeVisible()
    const trail = page.getByRole('navigation', { name: 'breadcrumb' })
    await expect(trail.locator('[aria-current="page"]')).toHaveText('Daily inventory check')
    const moreActions = page.getByRole('button', { name: 'More workflow actions' })
    await expect(moreActions).toBeVisible()
    await expect(page.getByRole('button', { name: 'Workflow details' })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Workflow navigation' })).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
        document.documentElement.style.colorScheme = value === 'light' ? 'light' : 'dark'
      }, theme)
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
        `${width} ${theme}`
      ).toBeLessThanOrEqual(0)
    }
    await moreActions.click()
    await expect(page.getByRole('menuitem', { name: 'Run history' })).toBeVisible()
    await page.getByRole('menuitem', { name: 'Workflow details' }).click()
    const details = page.getByRole('dialog', { name: 'Workflow details' })
    await expect(details.getByRole('textbox', { name: 'Name' })).toHaveValue('Daily inventory check')
    // A dialog on desktop, a bottom drawer below its breakpoint.
    await expect(details.and(page.locator('[data-slot="dialog-content"]'))).toHaveCount(width < 1024 ? 0 : 1)
    await details.getByRole('button', { name: 'Done' }).click()
    await expect(moreActions).toBeFocused()
    await page.getByRole('button', { name: 'Edit step 2: Wait for a duration', exact: true }).click()
    if (width < 1280) {
      const inspector = page.getByRole('dialog', { name: 'Edit step', exact: true })
      await expect(inspector).toBeVisible()
      await inspector.getByRole('button', { name: 'Close inspector' }).click()
      await expect(inspector).not.toBeVisible()
      const wait = page.getByRole('button', { name: 'Edit step 2: Wait for a duration', exact: true })
      await expect(wait).toBeFocused()
      if (width < 640) {
        await wait.press('Alt+ArrowUp')
        await expect(page.getByRole('button', { name: 'Edit step 1: Wait for a duration', exact: true })).toBeVisible()
      }
    } else {
      const inspector = page.getByRole('region', { name: 'Step configuration' })
      await expect(inspector.getByRole('heading', { name: 'Wait for a duration', exact: true })).toBeVisible()
      await expect(inspector.getByRole('button', { name: 'More step actions', exact: true })).toBeVisible()
    }
  }
  expect(errors).toEqual([])
})

test('long workflows draw only the steps on screen and keep the editor in place', async ({ page, isMobile }) => {
  await page.goto('/skeleton-contract-test?editor=workflow-long')
  const canvas = workflowCanvas(page)
  const toolbar = page.locator('[data-workflow-toolbar]')
  const first = canvas.getByRole('button', { name: 'Edit step 1: Device control', exact: true })
  const last = canvas.getByRole('button', { name: 'Edit step 27: Wait for a duration', exact: true })
  await expect(first).toBeVisible()
  // Steps off screen are not in the page at all.
  const drawn = await canvas.locator('[data-step-select]').count()
  expect(drawn).toBeGreaterThan(0)
  expect(drawn).toBeLessThan(27)
  await expect(last).toHaveCount(0)

  // The canvas pans inside a fixed workspace: the page itself never scrolls.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0)
  // Scrolling pans the drawing, and the steps that come on screen are drawn. Touch emulation sends no wheel events.
  if (!isMobile) {
    // The step library and the inspector float over the canvas, so wheel over the strip of canvas between them.
    const library = (await page.getByRole('region', { name: 'Step library' }).boundingBox())!
    const inspector = (await page.getByRole('region', { name: 'Step configuration' }).boundingBox())!
    const box = (await canvas.boundingBox())!
    await page.mouse.move((library.x + library.width + inspector.x) / 2, box.y + box.height / 2)
    for (let index = 0; index < 10 && !(await last.count()); index++) await page.mouse.wheel(0, 600)
    await expect(last).toBeAttached()
    await expect(first).toHaveCount(0)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
  }

  for (const name of ['More workflow actions', 'Undo', 'Redo']) {
    await expect(toolbar.getByRole('button', { name, exact: true })).toBeInViewport()
  }
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeInViewport()
  if (!isMobile) {
    for (const name of ['Visual editor', 'YAML']) {
      await expect(toolbar.getByRole('radio', { name, exact: true })).toBeInViewport()
    }
  }
})

test('the canvas fills the workspace and the inspector floats over it at its content height', async ({
  page,
  isMobile
}) => {
  test.skip(isMobile, 'The inspector opens as a sheet below 1280px.')
  await page.goto('/skeleton-contract-test?editor=workflow')
  const canvas = workflowCanvas(page)
  const inspector = page.getByRole('region', { name: 'Step configuration' })
  for (const height of [720, 1000]) {
    await page.setViewportSize({ width: 1440, height })
    await canvas.getByRole('button', { name: 'Edit step 2: Wait for a duration', exact: true }).click()
    const canvasBox = (await canvas.boundingBox())!
    expect(canvasBox.x).toBe(0)
    expect(canvasBox.width).toBe(1440)
    expect(canvasBox.y + canvasBox.height).toBe(height)
    const inspectorBox = (await inspector.boundingBox())!
    expect(inspectorBox.x + inspectorBox.width).toBeLessThanOrEqual(1440)
    // The form with its Outcomes section needs about 690px: a tall window gets a panel that ends at its content
    // instead of an empty, viewport-tall box, and a short one caps it inside the shell's inset.
    const bottom = inspectorBox.y + inspectorBox.height
    if (height === 1000) expect(bottom).toBeLessThan(height - 120)
    else expect(bottom).toBeLessThanOrEqual(height - 8)
  }
})

test('Delete and Backspace remove the selected workflow step outside text fields', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=workflow')
  const canvas = workflowCanvas(page)
  const wait = canvas.getByRole('button', { name: 'Edit step 2: Wait for a duration', exact: true })
  await wait.click()
  await page.getByRole('spinbutton', { name: 'Duration' }).press('Backspace')
  await expect(wait).toBeVisible()

  await wait.press('Delete')
  await expect(wait).toHaveCount(0)
  const log = canvas.getByRole('button', { name: 'Edit step 2: Write to run log', exact: true })
  await expect(log).toBeFocused()
  await expect(log).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Backspace')
  await expect(log).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(log).toBeVisible()
})

test('workflow title can be renamed in place, canceled, and undone', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=workflow')
  const heading = page.getByRole('heading', { level: 1 })
  const title = heading.getByRole('button')
  const name = page.getByRole('textbox', { name: 'Workflow name' })
  await title.press('Enter')
  await expect(name).toBeFocused()
  await name.fill('Discard this title')
  await name.press('Escape')
  await expect(title).toHaveText('Daily inventory check')
  await expect(title).toBeFocused()

  await title.press('Enter')
  await name.fill('Morning inventory check')
  await name.press('Enter')
  await expect(title).toHaveText('Morning inventory check')
  await title.press('Control+z')
  await expect(title).toHaveText('Daily inventory check')

  await title.click()
  await name.fill('Evening inventory check')
  await name.press('Tab')
  await expect(title).toHaveText('Evening inventory check')
})

test('a long workflow title truncates without wrapping the parent breadcrumb', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones fold the parent pages into a menu.')
  for (const width of [1024, 1280, 1680]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=workflow')
    const title = page.getByRole('heading', { level: 1 }).getByRole('button')
    await title.click()
    await page
      .getByRole('textbox', { name: 'Workflow name' })
      .fill(`New workflow test ${'aha'.repeat(30)}j98ew7r89we7ur89weyh`)
    await page.keyboard.press('Enter')
    const parent = page.getByRole('navigation', { name: 'breadcrumb' }).getByRole('link', { name: 'Workflows' })
    // One line of text: the link never breaks inside its name.
    expect((await parent.boundingBox())!.height, `${width}`).toBeLessThanOrEqual(24)
    const heading = page.getByRole('heading', { level: 1 })
    // The title ends in an ellipsis instead of pushing the trail onto another line.
    const truncated = await heading.evaluate(element =>
      [element, ...element.querySelectorAll('*')].some(node => node.scrollWidth > node.clientWidth)
    )
    expect(truncated, `${width}`).toBe(true)
    expect((await heading.boundingBox())!.height, `${width}`).toBeLessThanOrEqual(24)
  }
})

test('workflow YAML fills the desktop workspace and validates edits in Monaco', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const workerErrors: string[] = []
  const recordError = (message: string) => {
    if (/Missing requestHandler|Could not create web worker/i.test(message)) workerErrors.push(message)
  }
  page.on('pageerror', error => recordError(error.message))
  page.on('console', message => recordError(message.text()))
  await page.goto('/skeleton-contract-test?editor=workflow')
  await page.getByRole('radio', { name: 'YAML', exact: true }).click()
  const section = page.getByRole('region', { name: 'Workflow YAML' })
  const editor = section.getByLabel('Automation YAML editor', { exact: true })
  await expect(editor.locator('.monaco-editor')).toBeVisible()
  await expect(editor).toHaveCSS('border-top-width', '0px')
  await expect(editor).toHaveCSS('border-radius', '0px')
  await expect.poll(() => editor.evaluate(element => innerHeight - element.getBoundingClientRect().bottom)).toBe(8)

  await editor.locator('.view-lines').click()
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('apiVersion: invalid\nkind: Workflow\n')
  await expect(editor.locator('.view-lines')).toContainText('invalid')
  await expect(editor.locator('.squiggly-error').first()).toBeVisible()
  expect(workerErrors).toEqual([])
})

test('mobile workflow keeps core actions visible and fits YAML above the dock', async ({ page }) => {
  for (const { width, height } of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 }
  ]) {
    await page.setViewportSize({ width, height })
    await page.goto('/skeleton-contract-test?editor=workflow-shell')
    const toolbar = page.locator('[data-workflow-toolbar]')
    const more = toolbar.getByRole('button', { name: 'More workflow actions' })
    // The canvas runs to the bottom of the screen, under the editor bar that replaces the bottom navigation.
    const bar = page.getByRole('toolbar', { name: 'Workflow editor' })
    const expectTools = async (names: string[]) => {
      await expect(bar.getByRole('button')).toHaveText(names)
      for (const name of names) {
        const button = bar.getByRole('button', { name, exact: true })
        await expect(button).toBeInViewport({ ratio: 1 })
        expect(Math.round((await button.boundingBox())!.height)).toBeGreaterThanOrEqual(44)
      }
    }
    await expectTools(['Add step', 'Fit', 'Run', 'Save'])
    await expect(bar.getByRole('link', { name: 'Back to Workflows', exact: true })).toHaveAttribute(
      'href',
      '/automations/workflows'
    )
    for (const name of ['Save', 'Run']) await expect(toolbar.getByRole('button', { name, exact: true })).toBeHidden()
    expect((await workflowCanvas(page).boundingBox())!.y + (await workflowCanvas(page).boundingBox())!.height).toBe(
      height
    )
    const gutter = width < 640 ? 16 : 24
    // Under the title stand undo and redo at the start, and Draft with AI and the menu at the end.
    const undoBox = (await toolbar.getByRole('button', { name: 'Undo', exact: true }).boundingBox())!
    const draftBox = (await toolbar.getByRole('button', { name: 'Draft with AI' }).boundingBox())!
    const moreBox = (await more.boundingBox())!
    expect(undoBox.x).toBe(gutter)
    expect(moreBox.x + moreBox.width).toBe(width - gutter)
    for (const box of [undoBox, draftBox]) expect(box.y + box.height / 2).toBeCloseTo(moreBox.y + moreBox.height / 2)
    await expect(toolbar.getByRole('group', { name: 'Editor mode' })).toBeHidden()

    await more.press('Enter')
    await expect(page.getByRole('menuitem', { name: 'Draft with AI' })).toBeHidden()
    const visual = page.getByRole('menuitemradio', { name: 'Visual editor' })
    const yaml = page.getByRole('menuitemradio', { name: 'YAML' })
    await expect(visual).toBeChecked()
    await expect(visual).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(yaml).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(more).toBeFocused()

    const editor = page.getByLabel('Automation YAML editor', { exact: true })
    await expect(editor.locator('.monaco-editor')).toBeVisible()
    await expectTools(['Run', 'Save'])
    const dock = page.getByRole('navigation', { name: 'Mobile navigation' })
    const dockBox = (await dock.boundingBox())!
    const toolbarBox = (await toolbar.boundingBox())!
    const box = (await editor.boundingBox())!
    expect(box.x).toBe(toolbarBox.x + gutter)
    expect(box.width).toBe(toolbarBox.width - gutter * 2)
    expect(box.y).toBe(toolbarBox.y + toolbarBox.height + 8)
    expect(dockBox.y - (box.y + box.height)).toBe(16)
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)

    await more.click()
    await expect(yaml).toBeChecked()
    await visual.click()
    await expect(workflowCanvas(page)).toBeVisible()
    await expectTools(['Add step', 'Fit', 'Run', 'Save'])
    await more.click()
    await expect(visual).toBeChecked()
    await visual.click()
    await expect(workflowCanvas(page)).toBeVisible()
  }
})

test('workflow details opens from the keyboard and closes back to the menu button', async ({ page, isMobile }) => {
  await page.goto('/skeleton-contract-test?editor=workflow-create')
  const actions = page.getByRole('button', { name: 'More workflow actions' })
  await actions.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Run history' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Workflow details' }).press('Enter')
  const details = page.getByRole('dialog', { name: 'Workflow details' })
  // A drawer takes the focus itself, so that a phone does not open its keyboard over it.
  if (isMobile) await expect.poll(() => details.evaluate(node => node.contains(document.activeElement))).toBe(true)
  else await expect(details.getByRole('textbox', { name: 'Name' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(details).not.toBeVisible()
  await expect(actions).toBeFocused()
})

test('scheduled targets link to the first machine and name the others', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=workflows')
  await expect(page.getByRole('columnheader', { name: 'Scheduled targets' })).toBeVisible()
  await expect(page.getByRole('button', { name: '1 more: External lab phone' })).toBeVisible()
  await expect(page.locator('tbody a[href="/machines/android/preview-app"]')).toHaveCount(1)
})

test('run history uses breadcrumbs and keeps filter chips compact and aligned', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=run-history')
    const breadcrumb = page.getByRole('navigation', { name: 'breadcrumb' })
    await expect(breadcrumb.getByRole('link', { name: 'Daily inventory check' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Back to editor' })).toHaveCount(0)
    await expect(page.getByRole('navigation', { name: 'Workflow navigation' })).toHaveCount(0)

    const filters = page.getByRole('button', { name: /^Filters/ })
    await filters.click()
    const dialog = page.getByRole('dialog', { name: 'Filters' })
    await dialog.getByRole('combobox', { name: 'Status', exact: true }).click()
    await page.getByRole('option', { name: 'Queued' }).click()
    await dialog.getByRole('button', { name: 'Done' }).click()
    const summary = page.getByRole('group', { name: 'Active filters' })
    const chip = summary.getByRole('button', { name: 'Remove Status filter' })
    await expect(chip).toHaveAccessibleDescription('Queued')
    const target = (await chip.boundingBox())!
    const badge = summary.getByText('Queued', { exact: true }).locator('..')
    const surface = (await badge.boundingBox())!
    // Chips share the grid panel's outer edge; the table sits inside the panel's padding.
    const panel = (await page.locator('[data-slot="data-grid-panel"]').boundingBox())!
    expect(surface.x).toBe(panel.x)
    expect(surface.height).toBeLessThanOrEqual(24)
    if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
      expect(target.height).toBeGreaterThanOrEqual(44)
    }
    await chip.press('Enter')
    await expect(summary).toHaveCount(0)
    await expect(filters).toBeFocused()
  }
})

test('step actions preserve selection, ordering and keyboard catalog choice', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/skeleton-contract-test?editor=workflow')
  await page.getByRole('button', { name: 'Edit step 1: Device control', exact: true }).focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(page.getByRole('button', { name: 'Edit step 1: Wait for a duration', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Edit step 2: Device control', exact: true }).click()
  const inspector = page.getByRole('region', { name: 'Step configuration' })
  const stepMenu = inspector.getByRole('button', { name: 'More step actions', exact: true })
  await expect(stepMenu).toBeVisible()
  await expect(inspector.getByRole('combobox', { name: 'Change action' })).toHaveCount(0)
  await stepMenu.click()
  await page.getByRole('menuitem', { name: 'Replace block' }).click()
  const catalog = page.getByRole('dialog', { name: 'Replace block' })
  const action = catalog.getByRole('searchbox', { name: 'Search steps' })
  await expect(action).toBeFocused()
  await action.fill('debug.log')
  await expect(catalog.getByRole('button', { name: 'Replace with Write to run log' })).toBeVisible()
  await action.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(catalog).toHaveCount(0)
  await expect(stepMenu).toBeFocused()
  await expect(page.getByRole('button', { name: 'Edit step 2: Write to run log', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )
  // The selected step's card carries its actions where a pointer can hover; touch screens hide them.
  if (!isMobile) {
    const canvas = workflowCanvas(page)
    const steps = canvas.locator('[data-step-select]')
    const actions = canvas
      .locator('.react-flow__node')
      .filter({ has: page.locator('[data-step-select][aria-pressed="true"]') })
      .getByRole('toolbar', { name: 'Step actions' })
    await actions.getByRole('button', { name: 'Duplicate', exact: true }).click()
    await expect(steps).toHaveCount(4)
    await canvas.getByRole('button', { name: 'Edit step 3: Write to run log', exact: true }).click()
    await actions.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(steps).toHaveCount(3)
  }
  await page.getByRole('radio', { name: 'YAML', exact: true }).click()
  await expect(page.getByRole('radio', { name: 'YAML', exact: true })).toHaveAttribute('aria-checked', 'true')
})

test('phones move, duplicate and delete a step from its sheet', async ({ page, isMobile }, testInfo) => {
  test.skip(!isMobile, 'Pointers use the toolbar on the step card.')
  await page.goto('/skeleton-contract-test?editor=workflow')
  const canvas = workflowCanvas(page)
  const steps = canvas.locator('[data-step-select]')
  const sheet = page.getByRole('dialog', { name: 'Edit step', exact: true })
  const runFromMenu = async (step: string, action: string) => {
    if (!(await sheet.isVisible())) await canvas.getByRole('button', { name: step, exact: true }).click()
    await sheet.getByRole('button', { name: 'More step actions' }).click()
    await page.getByRole('menuitem', { name: action, exact: true }).click()
  }

  await runFromMenu('Edit step 2: Wait for a duration', 'Move step up')
  await sheet.getByRole('button', { name: 'Close inspector' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'moved to position 1.' })).toBeAttached()
  await expect(canvas.getByRole('button', { name: 'Edit step 1: Wait for a duration', exact: true })).toBeVisible()

  await runFromMenu('Edit step 1: Wait for a duration', 'Duplicate')
  await expect(sheet).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('step-sheet.png'), animations: 'disabled' })
  await sheet.getByRole('button', { name: 'Close inspector' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(steps).toHaveCount(4)
  await expect(canvas.getByRole('button', { name: 'Edit step 2: Wait for a duration', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true'
  )

  // Deleting closes the sheet with its step.
  await runFromMenu('Edit step 2: Wait for a duration', 'Delete step')
  await expect(sheet).toHaveCount(0)
  await expect(steps).toHaveCount(3)
})

test('adds a swipe from the grouped catalog and replaces it from the inspector menu', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=workflow')
  await workflowCanvas(page).getByRole('button', { name: 'Insert step before Write to run log', exact: true }).click()
  const add = page.getByRole('dialog', { name: 'Insert step before Write to run log' })
  await expect(add.getByRole('region', { name: 'Touch & gestures' })).toBeVisible()
  const search = add.getByRole('searchbox', { name: 'Search steps' })
  await expect(search).toBeFocused()
  await search.fill('scroll')
  await expect(add.getByRole('region', { name: 'Network' })).toHaveCount(0)
  await add.getByRole('button', { name: 'Add Swipe', exact: true }).click()
  const duration = page.getByRole('spinbutton', { name: 'Duration' })
  await duration.fill('500')
  await page.getByRole('radio', { name: 'Right', exact: true }).click()
  await expect(duration).toHaveValue('500')
  await expect(page.getByRole('radio', { name: 'Right', exact: true })).toBeChecked()
  await page.getByRole('radio', { name: 'Custom', exact: true }).click()
  await expect(page.getByRole('spinbutton', { name: 'Start X' })).toHaveValue('20')
  await expect(page.getByRole('spinbutton', { name: 'End X' })).toHaveValue('80')
  const menu = page.getByRole('button', { name: 'More step actions' })
  await menu.click()
  await page.getByRole('menuitem', { name: 'Replace block' }).click()
  const replace = page.getByRole('dialog', { name: 'Replace block' })
  await expect(replace.getByRole('searchbox', { name: 'Search steps' })).toBeFocused()
  await replace.getByRole('searchbox', { name: 'Search steps' }).press('Escape')
  await expect(replace).toHaveCount(0)
  await expect(menu).toBeFocused()
  await expect(duration).toHaveValue('500')
})

test('uses the full inspector width and keeps step-specific options inline', async ({ page, isMobile }) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=workflow')
  await workflowCanvas(page).getByRole('button', { name: 'Insert step before Write to run log', exact: true }).click()
  const add = page.getByRole('dialog', { name: 'Insert step before Write to run log' })
  await add.getByRole('searchbox', { name: 'Search steps' }).fill('android.launchPackage')
  await add.getByRole('button', { name: 'Add Launch app', exact: true }).click()
  const inspector = isMobile
    ? page.getByRole('dialog', { name: 'Edit step' })
    : page.getByRole('region', { name: 'Step configuration' })
  const packageId = inspector.getByRole('textbox', { name: 'Android package ID' })
  const timeout = inspector.getByRole('spinbutton', { name: 'Timeout' })
  const options = inspector.getByText('Launch timeout', { exact: true })
  await expect(packageId).toBeVisible()
  const panel = (await inspector.boundingBox())!
  const field = (await packageId.boundingBox())!
  expect(field.x - panel.x).toBeCloseTo(panel.x + panel.width - field.x - field.width, 0)
  await expect(timeout).not.toBeVisible()
  await options.click()
  await expect(timeout).toBeVisible()
  await timeout.fill('12.5')
  await options.click()
  await expect(timeout).not.toBeVisible()
  await expect(inspector.getByText('· Custom timeout', { exact: true })).toBeVisible()
  await options.click()
  await expect(timeout).toHaveValue('12.5')
})

test('workflow history restores step moves and metadata edits', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=workflow')
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  const redo = page.getByRole('button', { name: 'Redo', exact: true })
  await expect(undo).toBeDisabled()
  await page.getByRole('button', { name: 'Edit step 1: Device control', exact: true }).focus()
  await page.keyboard.press('Alt+ArrowDown')
  await expect(page.getByRole('button', { name: 'Edit step 1: Wait for a duration', exact: true })).toBeVisible()
  await undo.click()
  await expect(page.getByRole('button', { name: 'Edit step 1: Device control', exact: true })).toBeVisible()
  await redo.click()
  await expect(page.getByRole('button', { name: 'Edit step 1: Wait for a duration', exact: true })).toBeVisible()

  const moreActions = page.getByRole('button', { name: 'More workflow actions' })
  await moreActions.click()
  await page.getByRole('menuitem', { name: 'Workflow details' }).click()
  const details = page.getByRole('dialog', { name: 'Workflow details' })
  await details.getByRole('textbox', { name: 'Name' }).fill('Revised workflow')
  await details.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('heading', { name: 'Revised workflow' })).toBeVisible()
  await moreActions.press('Control+z')
  await expect(page.getByRole('heading', { name: 'Daily inventory check' })).toBeVisible()
  await moreActions.press('Control+y')
  await expect(page.getByRole('heading', { name: 'Revised workflow' })).toBeVisible()
})

test('trigger setup groups searchable targets and schedule without nested cards', async ({ page }) => {
  await page.route('**/api/bff/schedules/preview?**', route =>
    route.fulfill({
      json: {
        ok: true,
        requestId: 'schedule-preview',
        data: { timeZone: 'Europe/Warsaw', nextRunAt: '2026-12-13T02:00:00.000Z' }
      }
    })
  )
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/skeleton-contract-test?editor=triggers')
    await page.getByRole('button', { name: 'New schedule', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'New schedule', exact: true })
    await expect(dialog.and(page.locator('[data-slot="dialog-content"]'))).toHaveCount(width < 1024 ? 0 : 1)
    await dialog.getByRole('combobox', { name: /^Workflow/ }).fill('warehouse')
    await page.getByRole('option', { name: /^Daily inventory check/ }).click()
    const app = dialog.getByRole('combobox', { name: /^Machine/ })
    await app.fill('Reports')
    await page.getByRole('option', { name: /Reports worker/ }).click()
    await expect(app).toHaveValue('Reports worker')
    await expect(dialog.getByText('Schedule time zone: Europe/Warsaw')).toBeVisible()
    await expect(dialog.getByRole('time')).toHaveAttribute('datetime', '2026-12-13T02:00:00.000Z')
    await expect(dialog.getByRole('combobox', { name: 'Profile', exact: true })).toBeVisible()
    await dialog.getByRole('combobox', { name: 'Frequency', exact: true }).click()
    await page.getByRole('option', { name: 'Every week', exact: true }).click()
    await expect(dialog.getByRole('combobox', { name: 'Day of week', exact: true })).toBeVisible()
    await expect(dialog.getByRole('switch', { name: 'Start app if needed', exact: true })).toBeChecked()
    await dialog.getByRole('button', { name: 'Create schedule', exact: true }).scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
    await page.screenshot({
      path: test.info().outputPath(`rebroid-trigger-dialog-${width}.png`),
      animations: 'disabled'
    })
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
    const discard = page.getByRole('dialog', { name: 'Discard schedule draft?' })
    await discard.getByRole('button', { name: 'Discard draft', exact: true }).click()
    await expect(dialog).toHaveCount(0)
  }
})

test('new workflow loader shares the current ready layout', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && /hydrat|descendant|cannot contain|validateDOMNesting/i.test(message.text()))
      errors.push(message.text())
  })
  for (const width of widths) {
    await page.setViewportSize({ width, height: 1000 })
    const boxes = []
    for (const editor of ['workflow-create-loading&type=android', 'workflow-create']) {
      await page.goto(`/skeleton-contract-test?editor=${editor}`)
      const toolbar = page.getByRole('button', { name: 'Save', exact: true })
      await expect(toolbar).toBeVisible()
      if (editor.startsWith('workflow-create-loading')) await expect(toolbar).toBeDisabled()
      // A new workflow's menu holds only Details, so from 1536px it is a button of its own beside Import and Export.
      await expect(
        page.getByRole('button', { name: width >= 1536 ? 'Workflow details' : 'More workflow actions' })
      ).toBeVisible()
      const canvas = workflowCanvas(page)
      await expect(canvas).toBeVisible()
      boxes.push({ toolbar: (await toolbar.boundingBox())!, canvas: (await canvas.boundingBox())! })
      await expect(page.getByRole('navigation', { name: 'Workflow navigation' })).toHaveCount(0)
    }
    for (const key of ['x', 'y', 'width'] as const) {
      for (const region of ['toolbar', 'canvas'] as const) {
        expect(
          Math.abs(boxes[0][region][key] - boxes[1][region][key]),
          `${width} ${region} ${key}`
        ).toBeLessThanOrEqual(1)
      }
    }
  }
  expect(errors).toEqual([])
})

test('condition and repeat blocks retain labeled controls and branch editing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto('/skeleton-contract-test?editor=workflow')
  const inspector = page.getByRole('region', { name: 'Step configuration' })
  await workflowCanvas(page).getByRole('button', { name: 'Insert step before Write to run log', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Add Condition', exact: true }).first().click()
  await expect(inspector.getByRole('combobox', { name: 'Value', exact: true })).toBeVisible()
  await expect(inspector.getByRole('combobox', { name: 'Condition', exact: true })).toBeVisible()
  await inspector.getByRole('button', { name: 'Add AND rule', exact: true }).click()
  await expect(inspector.getByRole('combobox', { name: 'Condition', exact: true })).toHaveCount(2)
  // The condition's branches push the later steps off screen: insert before it instead.
  await workflowCanvas(page).getByRole('button', { name: 'Insert step before Condition', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Add Repeat', exact: true }).first().click()
  await expect(inspector.getByRole('spinbutton', { name: 'Number of times', exact: true })).toBeVisible()
  await inspector.getByRole('combobox', { name: 'Mode', exact: true }).click()
  await page.getByRole('option', { name: 'While condition is true', exact: true }).click()
  await expect(inspector.getByRole('spinbutton', { name: 'Number of times', exact: true })).toHaveCount(0)
  await expect(inspector.getByRole('spinbutton', { name: 'Maximum iterations', exact: true })).toBeVisible()
  await expect(inspector.getByRole('combobox', { name: 'Value', exact: true })).toBeVisible()
})

test('loading workflow does not capture global paste shortcuts', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=workflow-create-loading&type=android')
  await expect(workflowCanvas(page)).toBeVisible()
  const intercepted = await page.evaluate(() => {
    const clipboardData = new DataTransfer()
    clipboardData.setData(
      'text/plain',
      JSON.stringify({
        type: 'rebroid.workflow.step',
        version: 1,
        step: { kind: 'action', id: 'pasted', clientKey: 'pasted', uses: 'debug.log', withJson: '{}' }
      })
    )
    const event = new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  })
  expect(intercepted).toBe(false)
})

test('a step can be inserted between two steps and lands where the dialog says', async ({ page, isMobile }) => {
  await page.goto('/skeleton-contract-test?editor=workflow')
  const canvas = workflowCanvas(page)
  await canvas.getByRole('button', { name: 'Insert step before Wait for a duration', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Insert step before Wait for a duration' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Paste block before Wait for a duration' })).toBeVisible()
  await page.keyboard.type('Write to run log')
  await page.keyboard.press('Enter')
  await expect(dialog).toHaveCount(0)
  if (isMobile) {
    // Phones open the new step's settings sheet so it can be configured right away.
    await expect(page.getByRole('dialog', { name: 'Edit step' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    // The step the insert pushed down is now off screen, and off-screen steps are not drawn.
    await page
      .getByRole('toolbar', { name: 'Workflow editor' })
      .getByRole('button', { name: 'Fit', exact: true })
      .click()
  }
  const inserted = canvas.getByRole('button', { name: 'Edit step 2: Write to run log', exact: true })
  await expect(inserted).toHaveAttribute('aria-pressed', 'true')
  await expect(canvas.getByRole('button', { name: 'Edit step 3: Wait for a duration', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(canvas.getByRole('button', { name: 'Edit step 2: Wait for a duration', exact: true })).toBeVisible()
})

test('asks what a new workflow runs on, with a card per type', async ({ page, isMobile }, testInfo) => {
  const width = isMobile ? 390 : 1440
  await page.setViewportSize({ width, height: 844 })
  await page.goto('/skeleton-contract-test?editor=workflow-choose-type')
  const cards = page.getByRole('group', { name: 'What does this workflow run on?' })
  const card = (name: string) => cards.getByRole('link', { name, exact: true })
  await expect(card('Android')).toHaveAttribute('href', '/automations/workflows/new?type=android')
  await expect(card('Virtual machine')).toHaveAttribute('href', '/automations/workflows/new?type=virtual-machine')
  await expect(page.getByRole('heading', { name: 'New workflow', level: 1 })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  await page.screenshot({ path: testInfo.outputPath('choose-type.png'), animations: 'disabled' })
  const box = (await card('Android').boundingBox())!
  await page.goto('/skeleton-contract-test?editor=workflow-choose-type-loading')
  await expect(cards).toHaveAttribute('aria-busy', 'true')
  const placeholder = (await cards.locator(':scope > div').first().boundingBox())!
  expect(placeholder.x).toBeCloseTo(box.x, 0)
  expect(placeholder.y).toBeCloseTo(box.y, 0)
  expect(placeholder.width).toBeCloseTo(box.width, 0)
})

test('changes the type of a workflow once its steps allow it, and takes it back', async ({
  page,
  isMobile
}, testInfo) => {
  const width = isMobile ? 390 : 1440
  await page.setViewportSize({ width, height: 844 })
  await page.goto('/skeleton-contract-test?editor=workflow')
  const canvas = workflowCanvas(page)
  const start = canvas.getByRole('button', { name: 'Edit how the workflow starts and its inputs' })
  const inputs = page.getByRole('region', { name: 'Workflow inputs' })
  const chip = inputs.getByRole('button', { name: /^Machine: / })
  const dialog = page.getByRole('dialog', { name: 'Change type' })
  const closeSheet = async () => {
    if (!isMobile) return
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  const change = dialog.getByRole('button', { name: 'Change type' })

  await start.click()
  await expect(chip).toHaveText('Machine: Android')
  await page.screenshot({ path: testInfo.outputPath('machine-input.png'), animations: 'disabled' })
  await chip.click()
  await expect(dialog.getByText('These steps do not work on virtual machines')).toBeVisible()
  await expect(dialog.getByText('Device control')).toBeVisible()
  await expect(change).toBeDisabled()
  await page.screenshot({ path: testInfo.outputPath('change-type-refused.png'), animations: 'disabled' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()
  await closeSheet()

  await canvas.getByRole('button', { name: /^Edit step 1: / }).click()
  await closeSheet()
  await canvas.getByRole('button', { name: /^Edit step 1: / }).focus()
  await page.keyboard.press('Delete')
  await expect(canvas.getByRole('button', { name: /^Edit step 3: / })).toHaveCount(0)

  await start.click()
  await chip.click()
  await expect(dialog.getByText('1 schedule does not run until it has a virtual machine.')).toBeVisible()
  await expect(dialog.getByText('1 webhook listener does not run until it has a virtual machine.')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('change-type.png'), animations: 'disabled' })
  await change.click()
  await expect(chip).toHaveText('Machine: Virtual machine')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  await closeSheet()
  await page.getByRole('button', { name: 'Undo' }).click()
  await start.click()
  await expect(chip).toHaveText('Machine: Android')
})

test('starts a new virtual machine workflow with a step that works there', async ({ page, isMobile }, testInfo) => {
  await page.setViewportSize({ width: isMobile ? 390 : 1440, height: 844 })
  await page.goto('/skeleton-contract-test?editor=workflow-create&type=virtual-machine')
  const canvas = workflowCanvas(page)
  await expect(canvas.getByRole('button', { name: 'Edit step 1: Start machine' })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('new-machine-workflow.png'), animations: 'disabled' })
  await page.goto('/skeleton-contract-test?editor=workflow-create')
  await expect(canvas.getByRole('button', { name: /^Edit step 1: / })).not.toHaveText(/Start machine/)
})

test('shows the type of each workflow while there are several', async ({ page, isMobile }, testInfo) => {
  const width = isMobile ? 390 : 1440
  await page.setViewportSize({ width, height: 844 })
  await page.goto('/skeleton-contract-test?editor=workflows&state=types')
  await expect(page.getByRole('columnheader', { name: 'Type' })).toHaveCount(isMobile ? 0 : 1)
  await expect(page.getByRole('row', { name: /Restart the build server/ })).toContainText('Virtual machine')
  await expect(page.getByRole('row', { name: /Daily inventory check/ })).toContainText('Android')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  await page.screenshot({ path: testInfo.outputPath('workflow-types.png'), animations: 'disabled' })
  if (isMobile) return
  // The width that the list keeps beside the navigation and the shortcuts panel.
  await page.setViewportSize({ width: 872, height: 844 })
  const table = page.getByRole('table')
  const status = table.getByRole('cell').filter({ hasText: /Success$/ })
  expect(await status.evaluate(cell => cell.scrollWidth - cell.clientWidth)).toBe(0)
  const [cell, frame] = await Promise.all([status.boundingBox(), table.locator('..').boundingBox()])
  expect(cell!.x + cell!.width).toBeLessThanOrEqual(frame!.x + frame!.width)
})
