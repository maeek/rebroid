import { expect, test } from '@playwright/test'
import { inventoryLabels } from '../src/shared/model/applications/inventory-labels'
import { viewerPlacementCookie } from '../src/shared/model/settings/viewer-placement'
import type { Page, WebSocketRoute } from '@playwright/test'

// Below 48rem of content the viewer stacks above the tab instead of squeezing beside it (see use-side-viewer-fits).
const viewerBeside = async (page: Page) => {
  const frame = (await page.getByRole('complementary', { name: 'Android device' }).boundingBox())!
  const sections = (await page.getByRole('navigation', { name: 'App sections' }).boundingBox())!
  return frame.x >= sections.x + sections.width - 1
}

const viewerLayoutButton = /^Move viewer to /

test.beforeEach(async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: viewerPlacementCookie, value: 'right', url: baseURL }])
})

test('the live player follows the dock when the sidebar toggles at the content width cap', async ({ page }) => {
  await page.setViewportSize({ width: 2440, height: 1080 })
  await page.route('**/preview-display-frame', route =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body data-preview-display></body>' })
  )
  await page.goto('/skeleton-contract-test?editor=docked-viewer')

  const sidebar = page.getByRole('complementary', { name: 'Primary navigation' })
  const display = page.getByRole('region', { name: 'Inventory worker display' })
  const frame = display.locator('iframe[title="display viewer"]')
  const dock = page.getByRole('region', { name: 'Main display' })
  const footer = dock.locator('.viewer-chrome')
  const toolbar = dock.getByRole('group', { name: 'Device controls' })
  await expect(frame).toBeVisible()
  const frameBody = frame.contentFrame().locator('[data-preview-display]')
  await frameBody.evaluate(node => node.setAttribute('data-retained', 'true'))

  const assertAligned = async () => {
    const [video, controls, chrome] = await Promise.all([
      frame.boundingBox(),
      toolbar.boundingBox(),
      footer.boundingBox()
    ])
    expect(video!.x).toBeCloseTo(chrome!.x, 0)
    expect(video!.width).toBeCloseTo(chrome!.width, 0)
    expect(video!.x + video!.width).toBeLessThan(controls!.x)
    expect(video!.y + video!.height).toBeLessThan(chrome!.y)
    return video!
  }

  const initial = await assertAligned()
  for (const [label, width] of [
    ['Collapse sidebar', '64px'],
    ['Expand sidebar', '288px']
  ] as const) {
    await sidebar.getByRole('button', { name: label, exact: true }).click()
    await expect(sidebar).toHaveCSS('width', width)
    await expect(async () => {
      const video = await assertAligned()
      expect(video.width).toBe(initial.width)
      if (label === 'Collapse sidebar') expect(video.x).toBeLessThan(initial.x)
      else expect(video.x).toBeCloseTo(initial.x, 0)
    }).toPass({ timeout: 1500 })
    await expect(frameBody).toHaveAttribute('data-retained', 'true')
  }
})

test('the viewer defaults to the top for a new preference', async ({ page }) => {
  await page.context().clearCookies({ name: viewerPlacementCookie })
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=app-resource')
  const pane = page.getByRole('complementary', { name: 'Android device' })
  await expect(pane).toHaveAttribute('data-viewer-placement', 'top')
  const viewer = (await pane.boundingBox())!
  const heading = (await page.getByRole('heading', { level: 1 }).boundingBox())!
  expect(viewer.y + viewer.height).toBeLessThanOrEqual(heading.y)
})

test('narrow screens open the current section first and switch to a mounted device', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const pane = page.getByRole('complementary', { name: 'Android device' })
  const layout = page.getByRole('button', { name: viewerLayoutButton })

  await page.goto('/skeleton-contract-test?editor=app-resource-loading')
  const switcher = page.getByRole('group', { name: 'App workspace view' })
  await expect(switcher.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/devices')
  await expect(switcher.getByRole('button', { name: 'Start', exact: true })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Device', exact: true })).toBeDisabled()

  await page.route('**/preview-display-frame', route =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body data-preview-display></body>' })
  )
  await page.goto('/skeleton-contract-test?editor=agent&viewer=preview')
  const composer = page.getByRole('textbox', { name: 'Message the device agent' })
  await expect(composer).toBeInViewport()
  await expect(layout).toBeHidden()
  await expect(pane).toBeHidden()
  await composer.fill('Open Downloads')
  const device = page.getByRole('button', { name: 'Device', exact: true })
  const exit = page.getByRole('button', { name: 'Back to AI agent' })
  await device.press('Enter')
  await expect(pane).toBeVisible()
  await expect(exit).toBeFocused()
  const frame = page.locator('iframe[title="display viewer"]')
  await frame.evaluate(node => node.setAttribute('data-retained', 'true'))
  await exit.click()
  await expect(device).toBeFocused()
  await expect(composer).toHaveValue('Open Downloads')
  await expect(frame).toHaveAttribute('data-retained', 'true')
  await expect(frame).toBeHidden()
  await device.click()
  await expect(frame).toHaveAttribute('data-retained', 'true')

  await page.keyboard.press('Alt+Shift+L')
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(layout).toHaveAccessibleName('Move viewer to top')
  await page.setViewportSize({ width: 390, height: 800 })
  await expect(layout).toBeHidden()
})

test('the inline viewer fits the small viewport when mobile browser chrome is present', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.isMobile, 'Uses Chromium mobile browser chrome emulation')
  await page.setViewportSize({ width: 384, height: 600 })
  await page.goto('/skeleton-contract-test?editor=app-resource')
  await page.getByRole('button', { name: 'Device', exact: true }).click()
  const frame = page.getByRole('complementary', { name: 'Android device' }).locator('[data-viewer-frame]')
  const initial = (await frame.boundingBox())!
  const chrome = frame.locator('.viewer-chrome')
  await expect(chrome).toHaveCSS('height', '44px')
  await expect(chrome.getByRole('button', { name: 'Streaming settings' })).toHaveCSS('height', '44px')
  expect(initial.height).toBeGreaterThan(300)
  const viewportHeight = await page.evaluate(() => innerHeight)
  const session = await page.context().newCDPSession(page)
  await session.send('Emulation.setSmallViewportHeightDifferenceOverride', { difference: 64 })

  await expect.poll(async () => (await frame.boundingBox())!.height).toBeLessThan(initial.height)
  expect(await page.evaluate(() => innerHeight)).toBe(viewportHeight)
})

test('shared app chrome stays fixed when switching between diagnostics and AI agent', async ({ page }) => {
  for (const width of [1024, 1440, 2048]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=agent&view=diagnostics')
    await page.waitForFunction(() => (history.state as { __NA?: boolean } | null)?.__NA === true)
    const navigation = page.getByRole('navigation', { name: 'App sections' })
    const heading = page.getByRole('heading', { name: 'Inventory worker', exact: true })
    const frame = page.getByRole('complementary', { name: 'Android device' }).locator('[data-viewer-frame]')
    const settings = page.getByRole('button', { name: 'Streaming settings', exact: true })
    await expect(navigation.getByRole('link', { name: 'Diagnostics', exact: true })).toHaveAttribute(
      'aria-current',
      'page'
    )
    const measure = () =>
      Promise.all([heading.boundingBox(), navigation.boundingBox(), frame.boundingBox(), settings.boundingBox()])
    // Take the baseline once the first render has settled: two reads a frame apart must agree.
    let original = await measure()
    await expect
      .poll(async () => {
        await page.evaluate(() => new Promise(requestAnimationFrame))
        const next = await measure()
        const same = JSON.stringify(next) === JSON.stringify(original)
        original = next
        return same
      })
      .toBe(true)
    for (const view of ['ai-agent', 'diagnostics', 'ai-agent']) {
      await page.evaluate(next => {
        history.pushState(null, '', `/skeleton-contract-test?editor=agent&view=${next}`)
      }, view)
      await expect(
        navigation.getByRole('link', { name: view === 'ai-agent' ? 'AI agent' : 'Diagnostics', exact: true })
      ).toHaveAttribute('aria-current', 'page')
      // The new tab's content streams in; compare once it has settled.
      await expect
        .poll(async () => {
          const current = await measure()
          return Math.max(
            ...current.flatMap((box, index) =>
              (['x', 'y', 'width', 'height'] as const).map(dimension =>
                Math.abs(box![dimension] - original[index]![dimension])
              )
            )
          )
        }, `${width} ${view} chrome moved`)
        .toBeLessThanOrEqual(1)
      if (view === 'ai-agent') {
        const composer = page.getByRole('textbox', { name: 'Message the device agent' })
        if (await viewerBeside(page)) {
          await expect(composer).toBeVisible()
          expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1)
        } else {
          await composer.scrollIntoViewIfNeeded()
          await expect(composer).toBeInViewport()
          await page.evaluate(() => scrollTo(0, 0))
        }
      }
    }
  }
})

test('agent chat fits the viewport and keeps its composer reachable', async ({ page }, testInfo) => {
  for (const width of [390, 768, 1024, 1440, 2048]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=agent')
    const composer = page.getByRole('textbox', { name: 'Message the device agent' })
    await expect(composer).toBeVisible()
    if (width === 390)
      await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('agent-mobile.png'), fullPage: true })
    await page.getByRole('button', { name: 'Inspect screen', exact: true }).click()
    await expect(composer).toBeFocused()
    await expect(composer).not.toHaveValue('')
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0)
    if (width >= 1024 && (await viewerBeside(page))) {
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1)
      const dock = (await page.getByTestId('ai-agent-composer-dock').boundingBox())!
      expect(900 - dock.y - dock.height).toBeCloseTo(16, 0)
      if (width >= 1440) {
        const frame = page.getByRole('complementary', { name: 'Android device' }).locator('[data-viewer-frame]')
        const box = (await frame.boundingBox())!
        expect(900 - box.y - box.height).toBeCloseTo(16, 0)
      }
      const rect = await composer.boundingBox()
      expect(rect!.y + rect!.height).toBeLessThan(900)
      await page.mouse.move(rect!.x + 20, rect!.y + 20)
      await page.mouse.wheel(0, 900)
      expect(await page.evaluate(() => scrollY)).toBe(0)
    }
    if (width === 1440) await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('agent-empty.png') })
  }
})

test('external devices use the managed agent composer position', async ({ page }) => {
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const composer = page.getByTestId('ai-agent-composer-dock').locator('[data-slot="ai-prompt-composer"]')
    await page.goto('/skeleton-contract-test?editor=agent')
    await expect(composer).toBeInViewport()
    const bottomInset = () =>
      page.locator('.main-layout').evaluate(node => parseFloat(getComputedStyle(node).paddingBottom))
    const managed = (await composer.boundingBox())!
    const managedBottom = managed.y + managed.height + (await bottomInset())

    await page.goto('/skeleton-contract-test?editor=external-device-workspace&view=ai-agent')
    await expect(
      composer.getByText('Screen images and recognized text may be sent to the selected AI providers.')
    ).toBeVisible()
    const external = (await composer.boundingBox())!
    expect(external.y + external.height + (await bottomInset())).toBeCloseTo(managedBottom, 0)
    await expect(page.getByRole('textbox', { name: 'Message the device agent' })).toBeInViewport()
  }
})

test('verified observations open the cited evidence and focus its summary', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=agent&conversation=history')
  const transcript = page.getByRole('region', { name: 'AI agent transcript' })
  const turn = transcript.getByRole('article').last()
  const link = turn.getByRole('link', { name: 'Observation 1' })
  await expect(turn.getByText('Captured Android display settings.')).toBeHidden()
  await link.click()
  await expect(turn.getByText('Captured Android display settings.')).toBeVisible()
  await expect(turn.getByText('Inspected screen')).toBeVisible()
  await expect(turn.locator('summary')).toBeFocused()
})

test('long conversations scroll independently and can return to latest', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=agent&conversation=history')
  const transcript = page.getByRole('region', { name: 'AI agent transcript' })
  await expect(transcript.locator('article')).toHaveCount(15)
  const dock = page.getByTestId('ai-agent-composer-dock')
  const initialDock = await dock.boundingBox()
  await transcript.evaluate(node => {
    node.scrollTop = 0
    node.dispatchEvent(new Event('scroll'))
  })
  await expect(page.getByRole('button', { name: 'Latest messages' })).toBeVisible()
  await transcript.focus()
  await page.keyboard.press('PageDown')
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await page.getByRole('button', { name: 'Latest messages' }).click()
  await expect(page.getByRole('button', { name: 'Latest messages' })).toHaveCount(0)
  expect(await dock.boundingBox()).toEqual(initialDock)
  const composer = page.getByRole('textbox', { name: 'Message the device agent' })
  await composer.fill('Open Downloads')
  await composer.press('Enter')
  await expect(transcript.locator('article')).toHaveCount(16)
  await expect(composer).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Suggestions', exact: true })).toHaveCount(0)
  await expect(page.getByText('Suggested requests', { exact: true })).toBeHidden()
  await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('agent-history.png') })
})

test('stacked viewer floats without reconnecting and the chat passes wheel scrolling to the page', async ({
  page,
  baseURL
}) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.context().addCookies([{ name: viewerPlacementCookie, value: 'top', url: baseURL }])
  await page.route('**/preview-display-frame', route =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body data-preview-display></body>' })
  )
  const streams: WebSocketRoute[] = []
  let closedStreams = 0
  await page.routeWebSocket('**/preview-display-stream', stream => {
    streams.push(stream)
    stream.onClose(() => closedStreams++)
  })
  await page.addInitScript(() => {
    if (location.pathname !== '/preview-display-frame') return
    const url = new URL('/preview-display-stream', location.href)
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const stream = new WebSocket(url)
    stream.addEventListener('message', event => {
      if (typeof event.data === 'string') document.body.dataset.streamPacket = event.data
    })
  })
  await page.goto('/skeleton-contract-test?editor=agent&viewer=preview')
  const frame = page.locator('iframe[title="display viewer"]')
  const inertFrame = frame.and(page.locator('[inert] iframe'))
  const frameBody = frame.contentFrame().locator('[data-preview-display]')
  const transcript = page.getByRole('region', { name: 'AI agent transcript' })
  const closePreview = page.getByRole('button', { name: 'Close mini player' })
  const expectStreamPacket = async (packet: string) => {
    streams[0].send(packet)
    await expect(frameBody).toHaveAttribute('data-stream-packet', packet)
    expect(streams).toHaveLength(1)
    expect(closedStreams).toBe(0)
  }

  await expect(frame).toBeInViewport()
  await expect(inertFrame).toHaveCount(0)
  await expect(frameBody).toBeAttached()
  await expect.poll(() => streams.length).toBe(1)
  await expectStreamPacket('inline')
  const clipboard = page.getByRole('button', { name: 'Device clipboard' })
  await clipboard.click()
  const clipboardDialog = page.getByRole('dialog', { name: 'Device clipboard' })
  await expect(clipboardDialog.getByRole('textbox', { name: 'Clipboard text' })).toBeEditable()
  await page.keyboard.press('Escape')
  await expect(clipboard).toBeFocused()
  await page.evaluate(() => window.scrollBy(0, 650))
  await expect(closePreview).toBeInViewport()
  await expect(inertFrame).toHaveCount(1)
  await expectStreamPacket('floating')
  await expect(transcript).toBeInViewport()
  await transcript.hover()
  const scrolledDown = await page.evaluate(() => scrollY)
  await page.mouse.wheel(0, -350)
  await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(scrolledDown)

  await page.evaluate(() => window.scrollBy(0, 650))
  await expect(closePreview).toBeInViewport()
  const beforeClose = await page.evaluate(() => scrollY)
  await closePreview.click()
  await expect(closePreview).toHaveCount(0)
  expect(await page.evaluate(() => scrollY)).toBe(beforeClose)
  await expect(inertFrame).toHaveCount(0)
  await expectStreamPacket('dismissed')
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(frame).toBeInViewport()
  await expectStreamPacket('restored')
  await page.evaluate(() => window.scrollBy(0, 650))
  await expect(closePreview).toBeInViewport()
  await expect(inertFrame).toHaveCount(1)
  await expectStreamPacket('floating again')
  expect(errors).toEqual([])
})

test('Stop replaces Send and keyboard shortcuts queue drafts during a run', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  const input = page.getByRole('textbox', { name: 'Message the device agent' })
  const model = page.getByRole('button', { name: 'Agent settings: Device agent' })
  const composer = page.locator('[data-slot=ai-prompt-composer]')
  const checkActionSpacing = async (actionName: string) => {
    const action = await page.getByRole('button', { name: actionName, exact: true }).boundingBox()
    const selector = await model.boundingBox()
    expect(action!.x - (selector!.x + selector!.width)).toBeCloseTo(4, 0)
    const bounds = (await composer.boundingBox())!
    return { width: action!.width, height: action!.height, x: action!.x - bounds.x, y: action!.y - bounds.y }
  }

  await page.goto('/skeleton-contract-test?editor=agent')
  await input.fill('Inspect the device')
  const send = await checkActionSpacing('Send message')
  await page.goto('/skeleton-contract-test?editor=agent&conversation=working')
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
  expect(await checkActionSpacing('Stop')).toEqual(send)

  await input.fill('Open Settings')
  await input.press('Enter')
  await expect(input).toHaveValue('Open Settings\n')
  await input.press('Meta+Enter')
  await expect(input).toHaveValue('')
  await expect(page.getByText('Queued behind the current task.')).toBeVisible()
  await input.fill('Check brightness')
  await input.press('Control+Enter')
  await expect(input).toHaveValue('')
  await expect(page.getByText('Queued behind earlier tasks.')).toBeVisible()

  await input.fill('Open Display')
  await page.getByRole('button', { name: 'Queue message', exact: true }).click()
  await expect(input).toHaveValue('')
  await expect(page.getByText('Queued behind earlier tasks.')).toHaveCount(2)
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  const next = page.getByRole('button', { name: 'Run next task', exact: true })
  await expect(next).toBeEnabled()
  await expect(page.getByText(/Ready to run/)).toBeVisible()
  await next.click()
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible()
})

test('stopped devices retain drafts and model settings fit short screens', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 650 })
  await page.goto('/skeleton-contract-test?editor=agent&conversation=stopped')
  const composer = page.getByRole('textbox', { name: 'Message the device agent' })
  await composer.fill('Draft only')
  await composer.press('Enter')
  await expect(composer).toHaveValue('Draft only')
  await expect(page.getByRole('button', { name: 'Send message' })).toBeDisabled()
  await page.getByRole('button', { name: /^Agent settings:/ }).click()
  await expect(page.getByRole('button', { name: 'Device agent', exact: true })).toBeVisible()
  await expect(page.getByRole('spinbutton', { name: 'Run time limit' })).toBeHidden()
  const settings = page.getByRole('button', { name: 'Run settings' })
  await settings.focus()
  await settings.press('Enter')
  await expect(settings).toHaveAttribute('aria-expanded', 'true')
  await expect(page.getByRole('spinbutton', { name: 'Run time limit' })).toBeVisible()
  await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('agent-settings.png') })
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: /^Agent settings:/ })).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1)
})

test('model selection is direct and restores focus without exposing advanced controls', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=agent')
  const trigger = page.getByRole('button', { name: /^Agent settings:/ })
  await trigger.click()
  const picker = page.getByRole('dialog', { name: 'Choose AI model' })
  await expect(picker).toHaveCSS('border-top-width', '1px')
  const colors = await picker.evaluate(node => {
    const probe = document.createElement('span')
    probe.style.color = 'hsl(var(--surface-elevated))'
    node.append(probe)
    const expected = getComputedStyle(probe).color
    probe.remove()
    return { expected, actual: getComputedStyle(node).backgroundColor }
  })
  expect(colors.actual).toBe(colors.expected)
  await expect(picker.getByRole('combobox')).toHaveCount(0)
  await expect(picker.getByRole('spinbutton')).toHaveCount(0)
  const model = picker.getByRole('button', { name: 'Device agent', pressed: true })
  await expect(model).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await model.focus()
  await page.keyboard.press('Enter')
  await expect(picker).toHaveCount(0)
  await expect(trigger).toBeFocused()
})

test('phone drafts stay readable with and without a model', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.goto('/skeleton-contract-test?editor=agent&conversation=no-model')
  const composer = page.locator('[data-slot=ai-prompt-composer]')
  const draft = composer.getByRole('textbox')
  const hint = composer.getByRole('status')
  const boxBeforeTyping = (await composer.boundingBox())!
  expect(boxBeforeTyping.y + boxBeforeTyping.height).toBeLessThanOrEqual(780)
  await expect(hint).toHaveText('Sending requires a ready device and an enabled AI model.')
  await expect(draft).toHaveAccessibleDescription(await hint.innerText())
  await expect(composer.getByRole('button')).toHaveCount(1)
  await draft.fill('Inspect the display')
  await draft.press('Enter')
  await expect(draft).toHaveValue('Inspect the display')
  await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('agent-phone-no-model.png') })

  await page.goto('/skeleton-contract-test?editor=agent')
  const trigger = composer.getByRole('button', { name: /^Agent settings:/ })
  await trigger.click()
  const picker = page.getByRole('dialog', { name: 'Choose AI model' })
  await picker.getByRole('button', { name: 'Run settings' }).click()
  const limit = picker.getByRole('spinbutton', { name: 'Run time limit' })
  await limit.fill('8')
  await expect(picker.getByRole('button', { name: 'Check connection' })).toBeVisible()
  const box = (await picker.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  await page.screenshot({ animations: 'disabled', path: testInfo.outputPath('agent-phone-run-settings.png') })
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await trigger.click()
  await expect(picker.getByRole('button', { name: 'Run settings' })).toHaveAttribute('aria-expanded', 'false')
  await picker.getByRole('button', { name: 'Run settings' }).click()
  await expect(limit).toHaveValue('8')
})

test('agent surfaces stay consistent through themes and loading', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  for (const theme of ['light', 'dark', 'oled']) {
    await page.addInitScript(mode => localStorage.setItem('theme', mode), theme)
    await page.goto('/skeleton-contract-test?editor=agent&conversation=no-model')
    await expect(page.locator('html')).toHaveClass(new RegExp(theme))
    await expect(page.getByRole('textbox', { name: 'Message the device agent' })).toHaveAccessibleDescription(
      'Sending requires a ready device and an enabled AI model.'
    )
    await expect(page.getByRole('button', { name: /^Agent settings:/ })).toHaveCount(0)
    await page.screenshot({ animations: 'disabled', path: testInfo.outputPath(`agent-${theme}.png`) })
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1)
  }
  await page.goto('/skeleton-contract-test?editor=app-resource-loading&view=ai-agent')
  await expect(page.getByLabel('Loading AI chat history')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Message the device agent' })).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1)
})

test('app tabs keep the same device and tab position', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=app-resource')
  await page.waitForFunction(() => (history.state as { __NA?: boolean } | null)?.__NA === true)
  const navigation = page.getByRole('navigation', { name: 'App sections' })
  const pane = page.getByRole('complementary', { name: 'Android device' })
  const initialNavigation = (await navigation.boundingBox())!
  const initialPane = (await pane.boundingBox())!
  await pane.locator('[data-viewer-frame]').evaluate(element => element.setAttribute('data-retained', 'true'))

  for (const [view, label] of [
    ['configuration', 'Configuration'],
    ['diagnostics', 'Diagnostics'],
    ['overview', 'Overview']
  ]) {
    await page.evaluate(
      next => history.pushState(null, '', `/skeleton-contract-test?editor=app-resource&view=${next}`),
      view
    )
    await expect(navigation.getByRole('link', { name: label, exact: true })).toHaveAttribute('aria-current', 'page')
    await expect(pane.locator('[data-viewer-frame]')).toHaveAttribute('data-retained', 'true')
    const current = (await navigation.boundingBox())!
    expect(current.x).toBe(initialNavigation.x)
    expect(current.y).toBe(initialNavigation.y)
    expect(await pane.boundingBox()).toEqual(initialPane)
  }
})

test('viewer layout shortcut is discoverable and yields to editors and menus', async ({ page }, testInfo) => {
  test.skip(testInfo.project.use.hasTouch === true, 'Checks desktop hover and keyboard behavior')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=app-resource&view=configuration')
  const layout = page.getByRole('button', { name: viewerLayoutButton })
  const pane = page.getByRole('complementary', { name: 'Android device' })
  const frame = pane.locator('[data-viewer-frame]')
  await frame.evaluate(element => element.setAttribute('data-retained', 'true'))

  await expect(layout).toHaveAttribute('aria-keyshortcuts', 'Alt+Shift+L')
  await expect(layout).not.toHaveAttribute('title', /.+/)
  await layout.hover()
  const hint = page.getByRole('tooltip').filter({ hasText: 'Move viewer to top' })
  await expect(hint).toBeVisible()
  await expect(hint.locator('kbd')).toHaveText([/Alt|Option/, 'Shift', 'L'])

  await page.keyboard.press('Alt+Shift+L')
  await expect(pane).toHaveAttribute('data-viewer-placement', 'top')

  const name = page.getByRole('textbox', { name: /^Name/ })
  await name.focus()
  await page.keyboard.press('Alt+Shift+L')
  await expect(pane).toHaveAttribute('data-viewer-placement', 'top')
  await expect(name).toBeFocused()

  const configurationActions = page.getByRole('button', { name: 'More configuration actions' })
  await configurationActions.click()
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await page.keyboard.press('Alt+Shift+L')
  await expect(pane).toHaveAttribute('data-viewer-placement', 'top')
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(configurationActions).toBeFocused()

  await layout.focus()
  await page.keyboard.press('Alt+Shift+L')
  await expect(pane).not.toHaveAttribute('data-viewer-placement', 'top')
  await expect(layout).toBeFocused()
  await expect(frame).toHaveAttribute('data-retained', 'true')
})

test('viewer layout keeps breadcrumbs above the device and preserves the mounted viewer', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=app-resource')
  const breadcrumbs = page.getByRole('navigation', { name: 'breadcrumb' })
  const navigation = page.getByRole('navigation', { name: 'App sections' })
  const pane = page.getByRole('complementary', { name: 'Android device' })
  const frame = pane.locator('[data-viewer-frame]')
  const layout = page.getByRole('button', { name: viewerLayoutButton })
  const initialBreadcrumbs = (await breadcrumbs.boundingBox())!
  const initialNavigation = (await navigation.boundingBox())!
  const initialFrame = (await frame.boundingBox())!
  const appsCrumb = (await breadcrumbs.getByRole('link', { name: inventoryLabels.managedLink }).boundingBox())!
  const layoutButton = (await layout.boundingBox())!
  expect(Math.abs(layoutButton.y + layoutButton.height / 2 - (appsCrumb.y + appsCrumb.height / 2))).toBeLessThan(2)
  await frame.evaluate(element => element.setAttribute('data-retained', 'true'))

  await layout.click()
  await expect(pane).toHaveAttribute('data-viewer-placement', 'top')
  await expect(layout).toHaveAccessibleName('Move viewer to the right')
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(layout).toBeFocused()
  await expect(frame).toHaveAttribute('data-retained', 'true')
  await expect(navigation.getByRole('link', { name: 'Viewer', exact: true })).toHaveCount(0)
  await expect(page).toHaveURL(/editor=app-resource$/)

  const stackedBreadcrumbs = (await breadcrumbs.boundingBox())!
  const stackedNavigation = (await navigation.boundingBox())!
  const bottomSpace = await page.evaluate(() => (matchMedia('(pointer: coarse)').matches ? 8 : 16))
  await expect
    .poll(async () => {
      const box = (await pane.boundingBox())!
      return box.y + box.height
    })
    .toBeLessThanOrEqual(900 - bottomSpace)
  const stackedPane = (await pane.boundingBox())!
  expect(stackedBreadcrumbs.y).toBe(initialBreadcrumbs.y)
  expect(stackedPane.y).toBeGreaterThanOrEqual(stackedBreadcrumbs.y + stackedBreadcrumbs.height)
  expect(stackedNavigation.y).toBeGreaterThan(stackedPane.y + stackedPane.height)
  expect(stackedNavigation.width).toBeGreaterThan(initialNavigation.width)
  await expect
    .poll(async () => {
      const box = (await frame.boundingBox())!
      return Math.abs(box.width / box.height - initialFrame.width / initialFrame.height)
    })
    .toBeLessThan(0.01)

  await page.evaluate(() => {
    window.scrollTo(0, 80)
    history.pushState(null, '', '/skeleton-contract-test?editor=app-resource&view=diagnostics')
  })
  await expect(navigation.getByRole('link', { name: 'Diagnostics' })).toHaveAttribute('aria-current', 'page')
  expect(await page.evaluate(() => scrollY)).toBe(80)
  await page.evaluate(() => {
    history.pushState(null, '', '/skeleton-contract-test?editor=app-resource')
    window.scrollTo(0, 0)
  })
  await expect(navigation.getByRole('link', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')

  await layout.press('Enter')
  await expect(pane).not.toHaveAttribute('data-viewer-placement', 'top')
  await expect(frame).toHaveAttribute('data-retained', 'true')
  await expect(navigation.getByRole('link', { name: 'Viewer', exact: true })).toHaveCount(0)
  expect((await navigation.boundingBox())!.y).toBe(initialNavigation.y)

  await layout.click()
  const initialHtml = await page.request.get('/skeleton-contract-test?editor=app-resource')
  expect(await initialHtml.text()).toContain('data-viewer-placement="top"')
  await page.goto('/skeleton-contract-test?editor=app-resource-loading')
  await expect(pane).toHaveAttribute('data-viewer-placement', 'top')
  await page.goto('/skeleton-contract-test?editor=app-resource')
  await expect(pane).toHaveAttribute('data-viewer-placement', 'top')
  expect(await page.evaluate(() => scrollY)).toBe(0)

  await page.goto('/skeleton-contract-test?editor=general')
  const preference = page.getByRole('combobox', { name: 'Viewer layout' })
  await expect(preference).toHaveText('Viewer on top')
  await preference.click()
  await page.getByRole('option', { name: 'Viewer on the right' }).click()
  await page.goto('/skeleton-contract-test?editor=app-resource')
  await expect(pane).not.toHaveAttribute('data-viewer-placement', 'top')
})
