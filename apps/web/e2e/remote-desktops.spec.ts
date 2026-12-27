import { expect, test } from '@playwright/test'

const session = '/console/remote/sessions/c1d2e3f4-0a1b-4c2d-8e3f-4a5b6c7d8e9f'

test('the form of a remote desktop fills in what it can and checks the rest', async ({ page, isMobile }, testInfo) => {
  if (!isMobile) await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/skeleton-contract-test?editor=remote-desktop-new')
  await expect(page.getByRole('heading', { name: 'Remote desktop', level: 1 })).toBeVisible()
  const port = page.getByRole('textbox', { name: /^Port/ })
  const address = page.getByRole('textbox', { name: /^Address/ })
  await expect(port).toHaveValue('3389')
  await page.getByRole('radio', { name: 'SSH' }).click()
  await expect(port).toHaveValue('22')
  await address.fill('office.example.com')
  await expect(page.getByRole('textbox', { name: /^Name/ })).toHaveValue('office.example.com')
  // It asks each time it connects, unless somebody chooses to save a sign-in.
  await expect(page.locator('input[type="password"]')).toHaveCount(0)
  await address.fill('ssh://office.example.com')
  await page.getByRole('button', { name: 'Add remote desktop' }).click()
  await expect(page.getByText('Enter a host name or an IP address, without a port.')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('form.png'), fullPage: true })
})

test('a click connects, and what is typed goes over the socket only', async ({ page }, testInfo) => {
  const requests: string[] = []
  page.on('request', request => requests.push(`${request.url()} ${request.postData() ?? ''}`))
  let minted = 0
  await page.route('**/api/bff/remote-desktops/*/sessions', route => {
    minted += 1
    const origin = new URL(route.request().url()).origin.replace(/^http/, 'ws')
    return route.fulfill({
      json: {
        ok: true,
        data: { url: `${origin}${session}`, expiresAt: '2030-01-01T00:00:00.000Z' },
        requestId: 'preview'
      }
    })
  })
  const signIns: unknown[] = []
  await page.routeWebSocket(`**${session}`, socket => {
    socket.onMessage(data => {
      if (typeof data !== 'string') return
      const message = JSON.parse(data) as { type: string }
      if (message.type !== 'sign-in') return
      signIns.push(message)
      socket.send(JSON.stringify({ type: 'ready', encrypted: true }))
      socket.send(Buffer.from('Welcome to the office\r\n$ '))
    })
    socket.send(JSON.stringify({ type: 'sign-in-needed', fields: 'username-password' }))
  })

  await page.goto('/skeleton-contract-test?editor=remote-desktop')
  await expect(page.getByRole('heading', { name: 'Office PC', level: 1 })).toBeVisible()
  const connect = page.getByRole('button', { name: 'Connect', exact: true })
  await expect(connect).toBeVisible()
  expect(minted).toBe(0)
  await connect.click()

  const dialog = page.getByRole('dialog', { name: 'Sign in to Office PC' })
  await dialog.getByLabel('User name').fill('test-user')
  await dialog.locator('input[type="password"]').fill('test-password')
  // Only somebody who turns this on has it saved, which goes through a request.
  await expect(dialog.getByRole('switch', { name: 'Save this sign-in' })).not.toBeChecked()
  await page.screenshot({ path: testInfo.outputPath('sign-in.png') })
  await dialog.getByRole('button', { name: 'Connect', exact: true }).click()

  await expect(page.locator('.xterm-rows')).toContainText('Welcome to the office')
  await expect(dialog).toHaveCount(0)
  expect(signIns).toEqual([{ type: 'sign-in', username: 'test-user', password: 'test-password' }])
  expect(minted).toBe(1)
  expect(requests.filter(request => request.includes('test-password'))).toEqual([])
  await page.screenshot({ path: testInfo.outputPath('connected.png') })
})

test('the screen stays in its place when the page follows its skeleton', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=remote-desktop-loading')
  const before = (await page.locator('[data-slot="console-player-skeleton"]').boundingBox())!
  await page.goto('/skeleton-contract-test?editor=remote-desktop')
  const after = (await page.locator('[data-slot="console-player"]').boundingBox())!
  for (const side of ['x', 'y', 'width', 'height'] as const) expect(after[side]).toBeCloseTo(before[side], 0)
})

test('without the stream relay the page says so and keeps its details', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=remote-desktop-relay-missing')
  await expect(page.getByText('This remote desktop cannot be opened')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect', exact: true })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Details' })).toContainText('office.example.com:22')
})
