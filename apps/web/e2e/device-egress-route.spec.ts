import { expect, test, type Page } from '@playwright/test'

const networkTab = (page: Page, egress?: string) =>
  page.goto(`/skeleton-contract-test?editor=app-resource&view=network${egress ? `&egress=${egress}` : ''}`)

const routeSection = (page: Page) => page.getByRole('region', { name: 'Internet route' })

const chooseGateway = async (page: Page, name: string) => {
  await routeSection(page)
    .getByRole('button', { name: /^(Change|Choose) gateway$/ })
    .click()
  await page.getByRole('menuitemradio', { name: new RegExp(name) }).click()
  await expect(routeSection(page).getByText(name, { exact: true })).toBeVisible()
}

test('a device moves to an egress gateway and back from its Network tab', async ({ page }, testInfo) => {
  await networkTab(page)
  const section = routeSection(page)
  await expect(section.getByRole('radio', { name: /Direct/ })).toBeChecked()
  await expect(section).toContainText('local addresses on networks this server is attached to')

  await section.getByRole('radio', { name: /Through an egress gateway/ }).click()
  await chooseGateway(page, 'Netherlands')
  await expect(page.getByRole('menuitemradio')).toHaveCount(0)
  await expect(section).toContainText('Gateway (unsaved change)')
  await expect(section).toContainText('Open connections drop when you switch')
  await page.screenshot({ path: testInfo.outputPath('internet-route-draft.png'), fullPage: true })

  await page.getByRole('button', { name: 'Save changes' }).click()
  // Netherlands is down, so the saved route warns that the device has no internet.
  await expect(page.getByText('No internet through Netherlands')).toBeVisible()
  await expect(section.getByRole('radio', { name: /Through an egress gateway/ })).toBeChecked()
  await expect(section).not.toContainText('Open connections drop')

  await section.getByRole('radio', { name: /Direct/ }).click()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('No internet through Netherlands')).toHaveCount(0)
  await expect(section.getByRole('radio', { name: /Direct/ })).toBeChecked()
})

test('approved local destinations alone leave the gateway with nothing to carry', async ({ page }) => {
  await networkTab(page)
  const section = routeSection(page)
  await section.getByRole('radio', { name: /Through an egress gateway/ }).click()
  await expect(section).toContainText('The gateway carries no traffic')

  await page.getByRole('radio', { name: /Internet only/ }).click()
  await expect(section).not.toContainText('The gateway carries no traffic')
})

test('a device whose gateway is down says it has no internet', async ({ page }, testInfo) => {
  await networkTab(page, 'unreachable')
  const notice = page.getByText('No internet through Sweden VPN')
  await expect(notice).toBeVisible()
  await expect(page.getByRole('paragraph').filter({ hasText: /its tunnel is down/i })).toBeVisible()
  await expect(routeSection(page).getByText('Sweden VPN', { exact: true })).toBeVisible()
  await expect(routeSection(page)).toContainText('Tunnel down')
  await page.screenshot({ path: testInfo.outputPath('internet-route-unreachable.png'), fullPage: true })
})

test('someone without permission to use gateways sees the route but cannot change it', async ({ page }) => {
  await networkTab(page, 'no-permission')
  const section = routeSection(page)
  await expect(section).toContainText('Sweden VPN · Connected')
  await expect(section).toContainText('You need permission to use egress gateways')
  await expect(section.getByRole('radio')).toHaveCount(0)
  await expect(section.getByRole('button', { name: /gateway$/ })).toHaveCount(0)
})

test('the Overview names the gateway and links to the Network tab', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=app-resource&egress=unreachable')
  const route = page.getByRole('link', { name: 'Sweden VPN', exact: true })
  await expect(route).toBeVisible()
  await expect(route).toHaveAttribute('href', /view=network/)
  await expect(route.locator('xpath=..')).toContainText('Tunnel down')
})

test('a new device can start on an egress gateway', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=app')
  const networking = page.getByRole('button', { name: 'Change networking' })
  await networking.scrollIntoViewIfNeeded()
  await networking.click()
  const route = page.getByRole('radiogroup', { name: 'Internet route' })
  await expect(route.getByRole('radio', { name: /Direct/ })).toBeChecked()
  await route.getByRole('radio', { name: /Through an egress gateway/ }).click()
  const gateway = page.getByRole('button', { name: /^(Change|Choose) gateway$/ })
  await gateway.click()
  await expect(page.getByRole('menuitemradio', { name: /Netherlands/ })).toContainText('Tunnel down')
  await page.getByRole('menuitemradio', { name: /Sweden VPN/ }).click()
  await expect(page.getByText('Sweden VPN', { exact: true }).first()).toBeVisible()
  // The summary folds away on small screens, so only its presence is checked.
  await expect(page.getByText(/Approved destinations only · Route: Sweden VPN/)).toBeAttached()
})

test('the device grid marks routed devices with a key that names the gateway', async ({ page }, testInfo) => {
  await page.goto('/skeleton-contract-test?editor=device-inventory')
  const devices = page.getByRole('region', { name: 'Machines', exact: true })
  const connected = devices.getByRole('img', { name: 'Internet through Sweden VPN · Connected' })
  const down = devices.getByRole('img', { name: 'Internet through Netherlands · Tunnel down' })
  await expect(connected).toBeVisible()
  await expect(down).toBeVisible()
  // External devices never carry the key.
  await expect(devices.locator('[data-external-device] [data-egress-state]')).toHaveCount(0)

  const colours = await Promise.all([connected, down].map(key => key.evaluate(node => getComputedStyle(node).color)))
  expect(colours[0]).not.toBe(colours[1])

  if (testInfo.project.use.hasTouch) return
  await down.hover()
  // The key's own name is not text, so this finds the tooltip.
  await expect(page.getByText('Internet through Netherlands · Tunnel down', { exact: true })).toBeVisible()
})

test('external devices have no internet route', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=external-device-workspace')
  await expect(page.getByRole('main')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Network', exact: true })).toHaveCount(0)
  await expect(page.getByText('Internet route')).toHaveCount(0)
})
