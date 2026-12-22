import { expect, test, type Page } from '@playwright/test'
import { rowAction } from './row-action'

const gatewayRow = (page: Page, name: string) =>
  page.getByRole('row').filter({ has: page.getByText(name, { exact: true }) })

const openRowActions = async (page: Page, gateway: string) => {
  const row = gatewayRow(page, gateway)
  // A mouse reveals row actions on hover; touch screens always show them, and hovering a row hidden behind the
  // bottom navigation never settles there.
  if (!test.info().project.use.hasTouch) await row.hover()
  await row.getByRole('button', { name: 'Open row actions' }).click()
}

const openRowAction = async (page: Page, gateway: string, action: string) => {
  await openRowActions(page, gateway)
  await rowAction(page, action).click()
}

const expectNoHorizontalScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)

test('Networking holds Firewall and Egress gateways while Docker networks stay under Server', async ({ page }) => {
  await page.route('**/api/bff/shell/recent-devices', route =>
    route.fulfill({ json: { ok: true, data: [], requestId: 'preview' } })
  )
  await page.goto('/skeleton-contract-test?editor=egress-gateways')
  await expect(page.getByRole('heading', { level: 1, name: 'Egress gateways' })).toBeVisible()
  const desktop = page.viewportSize()!.width >= 1024
  let navigation = page.getByRole('complementary', { name: 'Primary navigation' })
  if (!desktop) {
    await page.getByRole('button', { name: 'More', exact: true }).click()
    navigation = page.getByRole('dialog', { name: 'Navigation' })
  }
  await navigation.getByRole('button', { name: 'Expand Networking menu' }).click()
  await expect(navigation.getByRole('link', { name: 'Firewall', exact: true })).toHaveAttribute(
    'href',
    '/admin/networking/firewall'
  )
  await expect(navigation.getByRole('link', { name: 'Egress gateways', exact: true })).toHaveAttribute(
    'href',
    '/admin/networking/egress-gateways'
  )
  await navigation.getByRole('button', { name: 'Expand Android menu' }).click()
  await expect(navigation.getByRole('link', { name: 'Display', exact: true })).toBeVisible()
  await expect(navigation.getByRole('link', { name: 'Firewall', exact: true })).toHaveCount(1)
  await navigation.getByRole('button', { name: 'Expand Docker menu' }).click()
  await expect(navigation.getByRole('link', { name: 'Networks', exact: true })).toHaveAttribute(
    'href',
    '/admin/docker/networks'
  )
})

test('gateways list their state and exit IP, and a test runs only on request', async ({ page }) => {
  for (const width of [390, 1440, 2048]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/skeleton-contract-test?editor=egress-gateways')
    const sweden = gatewayRow(page, 'Sweden VPN')
    await expect(sweden).toContainText('gluetun-se')
    await expect(sweden).toContainText('Connected')
    await expect(sweden).toContainText('185.65.134.1 · Sweden')
    const netherlands = gatewayRow(page, 'Netherlands')
    await expect(netherlands).toContainText('Tunnel down')
    await expect(netherlands).toContainText('Not tested')
    await expect(page.getByRole('heading', { name: /^(Connected|Tunnel down)$/ })).toHaveCount(0)
    await expectNoHorizontalScroll(page)
    for (const theme of ['light', 'dark', 'oled']) {
      await page.evaluate(value => {
        document.documentElement.className = value
      }, theme)
      await page.screenshot({
        path: `/tmp/rebroid-egress-gateways-${width}-${theme}-${test.info().project.name}.png`,
        animations: 'disabled'
      })
    }
  }

  await openRowAction(page, 'Sweden VPN', 'Test connection')
  await expect(gatewayRow(page, 'Sweden VPN')).toContainText('185.65.134.7 · Sweden')
  await expect(page.getByText('Exit IP 185.65.134.7 in Sweden.')).toBeVisible()

  await openRowAction(page, 'Netherlands', 'Test connection')
  await expect(page.getByText(/could not reach the exit IP service/)).toBeVisible()
  await expect(gatewayRow(page, 'Netherlands')).toContainText('Not tested')
})

test('adding a gateway explains the container change and lists only running containers', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=egress-gateways')
  await page.getByRole('button', { name: 'Add gateway' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add egress gateway' })
  await expect(dialog).toContainText('attaches the container to a new egress network and adds a small router')
  const add = dialog.getByRole('button', { name: 'Add gateway' })
  await expect(add).toBeDisabled()
  await dialog.getByRole('textbox', { name: /^Name/ }).fill('Germany')
  await dialog.getByRole('combobox', { name: /^Container/ }).click()
  await expect(page.getByRole('option')).toHaveCount(2)
  await page.getByRole('option', { name: /gluetun-de/ }).click()
  await expectNoHorizontalScroll(page)
  await page.screenshot({
    path: `/tmp/rebroid-egress-gateway-add-${test.info().project.name}.png`,
    animations: 'disabled'
  })
  await add.click()
  await expect(dialog).toBeHidden()
  const germany = gatewayRow(page, 'Germany')
  await expect(germany).toContainText('gluetun-de')
  await expect(germany).toContainText('Reconnecting')

  await openRowAction(page, 'Germany', 'Edit gateway')
  const edit = page.getByRole('dialog', { name: 'Edit Germany' })
  await edit.getByRole('textbox', { name: /^Name/ }).fill('Frankfurt')
  await edit.getByRole('button', { name: 'Save' }).click()
  await expect(gatewayRow(page, 'Frankfurt')).toContainText('gluetun-de')
})

test('a gateway moves to another container found by typing part of its image', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=egress-gateways')
  await openRowAction(page, 'Sweden VPN', 'Edit gateway')
  const edit = page.getByRole('dialog', { name: 'Edit Sweden VPN' })
  const picker = edit.getByRole('combobox', { name: /^Container/ })
  await picker.click()
  await picker.fill('linuxserver')
  await expect(page.getByRole('option')).toHaveCount(1)
  await page.getByRole('option', { name: /wireguard-office/ }).click()
  await edit.getByRole('button', { name: 'Move gateway' }).click()
  const confirm = page.getByRole('dialog', { name: 'Move Sweden VPN to wireguard-office?' })
  await expect(confirm).toContainText('never fall back to a direct route')
  await expectNoHorizontalScroll(page)
  await page.screenshot({
    path: `/tmp/rebroid-egress-gateway-move-${test.info().project.name}.png`,
    animations: 'disabled'
  })
  await confirm.getByRole('button', { name: 'Move gateway' }).click()
  await expect(edit).toBeHidden()
  await expect(gatewayRow(page, 'Sweden VPN')).toContainText('wireguard-office')
  await expect(gatewayRow(page, 'Sweden VPN')).toContainText('Reconnecting')
})

test('a VPN whose tunnel routes block the network is attached without a restart', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=egress-gateways')
  await expect(gatewayRow(page, 'Surfshark')).toContainText('Setup required')
  await expect(gatewayRow(page, 'Mullvad')).toContainText('Failing')
  await expect(page.getByText('Surfshark needs a change to its VPN container')).toBeVisible()

  await page.getByRole('button', { name: 'Complete setup' }).click()
  const details = page.getByRole('dialog', { name: 'Surfshark', exact: true })
  const choices = details.getByRole('region', { name: 'Setup choices' })
  // The compose change is the manual way, shown only once chosen.
  await expect(details.getByText('external: true')).toHaveCount(0)
  await choices.getByRole('button', { name: 'Attach manually' }).click()
  const steps = details.getByRole('list', { name: 'Manual setup steps' })
  await expect(steps).toContainText('network0: {}')
  await expect(steps).toContainText('rebroid-egress-0809559347ac:')
  await expect(steps).toContainText('ipv4_address: 172.23.0.2')
  await expect(steps).toContainText('external: true')
  await expect(steps).toContainText('docker compose up -d surfshark')
  await expect(steps.getByRole('button', { name: 'Copy compose snippet' })).toBeVisible()
  await expectNoHorizontalScroll(page)
  await page.screenshot({
    path: `/tmp/rebroid-egress-gateway-setup-${test.info().project.name}.png`,
    animations: 'disabled'
  })

  await details.getByRole('button', { name: 'Back' }).click()
  await choices.getByRole('button', { name: 'Attach for me' }).click()
  await expect(details).toBeHidden()
  const attach = page.getByRole('dialog', { name: 'Attach torrents-surfshark-1 to its egress network?' })
  await expect(attach).toContainText("adjusts torrents-surfshark-1's tunnel routes for a moment")
  await expect(attach).toContainText('Nothing restarts and the VPN stays connected.')
  await expect(attach).not.toContainText('torrents-transmission-1')
  await attach.getByRole('checkbox', { name: 'Keep attached' }).click()
  await expectNoHorizontalScroll(page)
  await page.screenshot({
    path: `/tmp/rebroid-egress-gateway-attach-${test.info().project.name}.png`,
    animations: 'disabled'
  })
  await attach.getByRole('button', { name: 'Attach network' }).click()
  await expect(attach).toBeHidden()
  await expect(page.getByText(/nothing was restarted/)).toBeVisible()
  await expect(gatewayRow(page, 'Surfshark')).toContainText('Reconnecting')
  await expect(page.getByText('Surfshark needs a change to its VPN container')).toHaveCount(0)
})

test('only when attaching without a restart fails does Rebroid offer a restart of every container sharing the network', async ({
  page
}) => {
  await page.goto('/skeleton-contract-test?editor=egress-gateways-attach-restart')
  await page.getByRole('button', { name: 'Complete setup' }).click()
  await page
    .getByRole('dialog', { name: 'Surfshark', exact: true })
    .getByRole('button', { name: 'Attach for me' })
    .click()
  const attach = page.getByRole('dialog', { name: 'Attach torrents-surfshark-1 to its egress network?' })
  await attach.getByRole('button', { name: 'Attach network' }).click()

  const restart = page.getByRole('dialog', { name: 'Restart torrents-surfshark-1 to attach the network?' })
  await expect(restart).toContainText('Attaching without a restart did not work')
  await expect(restart).toContainText('Choose Restart and attach to let Rebroid restart torrents-surfshark-1.')
  await expect(restart).toContainText('The VPN drops for a moment.')
  const shared = restart.getByRole('list', { name: 'Containers that share its network' })
  await expect(shared.getByRole('listitem')).toHaveCount(4)
  for (const name of ['torrents-transmission-1', 'torrents-sonarr-1', 'torrents-radarr-1'])
    await expect(shared.getByRole('listitem').filter({ hasText: name })).toContainText('Restarts')
  await expect(shared.getByRole('listitem').filter({ hasText: 'torrents-prowlarr-1' })).toContainText(
    'Stopped, left alone'
  )
  await expectNoHorizontalScroll(page)
  await page.screenshot({
    path: `/tmp/rebroid-egress-gateway-attach-restart-${test.info().project.name}.png`,
    animations: 'disabled'
  })
  await restart.getByRole('button', { name: 'Restart and attach' }).click()
  await expect(restart).toBeHidden()
  const result = page.getByTestId('toast-warning')
  await expect(result).toContainText('Restarted torrents-transmission-1, torrents-sonarr-1.')
  await expect(result).toContainText('Could not restart torrents-radarr-1: restart it yourself.')
  await expect(result).not.toContainText('paused')
  await expect(gatewayRow(page, 'Surfshark')).toContainText('Reconnecting')
})

test('a gateway is rebuilt from its row menu and says when its network is recreated', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=egress-gateways')
  await openRowAction(page, 'Mullvad', 'Rebuild gateway')
  const rebuild = page.getByRole('dialog', { name: 'Rebuild Mullvad?' })
  await expect(rebuild).toContainText('removes the egress adapter')
  await expect(rebuild).toContainText('Network rebroid-egress-1a2b3c4d5e6f is recreated')
  await expectNoHorizontalScroll(page)
  await page.screenshot({
    path: `/tmp/rebroid-egress-gateway-rebuild-${test.info().project.name}.png`,
    animations: 'disabled'
  })
  await rebuild.getByRole('button', { name: 'Rebuild gateway' }).click()
  await expect(rebuild).toBeHidden()
  await expect(page.getByText('Mullvad rebuilt')).toBeVisible()
  await expect(gatewayRow(page, 'Mullvad')).toContainText('Reconnecting')
})

test('a failed test keeps its error code and reference behind Error details', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=egress-gateways')
  await openRowAction(page, 'Netherlands', 'Test connection')
  const failure = page.getByTestId('toast-danger')
  await expect(failure).toContainText(/could not reach the exit IP service/)
  await failure.getByText('Error details').click()
  await expect(failure.getByText('Code: upstream_unavailable')).toBeVisible()
  await expect(failure.getByText('Reference: preview-request-1')).toBeVisible()
})

test('deleting a gateway that devices use is refused with those devices listed', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=egress-gateways')
  await openRowAction(page, 'Sweden VPN', 'Delete gateway')
  await page.getByRole('dialog', { name: 'Delete Sweden VPN?' }).getByRole('button', { name: 'Delete gateway' }).click()
  const refusal = page.getByRole('dialog', { name: 'Sweden VPN is still in use' })
  await expect(refusal.getByRole('link', { name: 'Signal' })).toHaveAttribute(
    'href',
    '/machines/android/preview-signal/network'
  )
  await expect(refusal.getByRole('link', { name: 'Wallet' })).toBeVisible()
  await expectNoHorizontalScroll(page)
  await page.screenshot({
    path: `/tmp/rebroid-egress-gateway-delete-refused-${test.info().project.name}.png`,
    animations: 'disabled'
  })
  await refusal.getByRole('button', { name: 'Close' }).click()
  await expect(refusal).toBeHidden()
  await expect(gatewayRow(page, 'Sweden VPN')).toContainText('Connected')

  await openRowAction(page, 'Netherlands', 'Delete gateway')
  await page
    .getByRole('dialog', { name: 'Delete Netherlands?' })
    .getByRole('button', { name: 'Delete gateway' })
    .click()
  await expect(gatewayRow(page, 'Netherlands')).toHaveCount(0)
})

test('an unsupported host says why gateways are unavailable', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=egress-gateways-unavailable')
  await expect(page.getByText('Egress gateways are unavailable', { exact: true })).toBeVisible()
  await expect(page.getByText(/cannot route through egress gateways on this host/)).toBeVisible()
  // Instead of a dead Add button, the notice says what to do next.
  await expect(page.getByRole('button', { name: 'Add gateway' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /Host requirements/ })).toBeVisible()
  await expectNoHorizontalScroll(page)
  await page.screenshot({
    path: `/tmp/rebroid-egress-gateways-unavailable-${test.info().project.name}.png`,
    animations: 'disabled'
  })

  // Rebroid cannot attach here, so only the manual way is open.
  await expect(page.getByText(/Rebroid cannot attach it while egress gateways are unavailable/)).toBeVisible()
  await page.getByRole('button', { name: 'Complete setup' }).click()
  const details = page.getByRole('dialog', { name: 'Surfshark', exact: true })
  const choices = details.getByRole('region', { name: 'Setup choices' })
  await expect(choices.getByRole('button', { name: 'Attach for me' })).toBeDisabled()
  await choices.getByRole('button', { name: 'Attach manually' }).click()
  const steps = details.getByRole('list', { name: 'Manual setup steps' })
  await expect(steps).toContainText('external: true')
  await expect(steps.getByRole('button', { name: 'Copy compose snippet' })).toBeVisible()
  await details.getByRole('button', { name: 'Done' }).click()
  await expect(details).toBeHidden()

  await openRowActions(page, 'Sweden VPN')
  await expect(rowAction(page, 'Test connection')).toBeDisabled()
})

test('feature management shows Egress gateways needing the firewall', async ({ page }) => {
  await page.goto('/skeleton-contract-test?editor=features')
  const platform = page.getByRole('region', { name: 'Platform', exact: true })
  await expect(platform).toContainText('Egress gateways')
  await expect(platform).toContainText('Requires Firewall enforcement.')
  await expect(platform.getByRole('switch', { name: 'Enable Egress gateways' })).toHaveAttribute(
    'aria-disabled',
    'true'
  )
})
