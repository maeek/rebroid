// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { EgressGatewaysPageClient } from './page-client'
import type { EgressGatewaysApi } from './egress-gateways-api'
import type { EgressGateway, EgressGatewayList } from '@/shared/contracts/egress-gateways'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/egress-gateways/actions', () => ({
  listEgressGatewaysAction: vi.fn(),
  listEgressGatewayCandidatesAction: vi.fn(),
  createEgressGatewayAction: vi.fn(),
  updateEgressGatewayAction: vi.fn(),
  deleteEgressGatewayAction: vi.fn(),
  testEgressGatewayAction: vi.fn()
}))
vi.mock('next/navigation', () => ({
  usePathname: () => '/security/egress-gateways',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams()
}))

const gateway = (overrides: Partial<EgressGateway>): EgressGateway => ({
  id: 'gw-se',
  name: 'Sweden VPN',
  sourceType: 'container',
  containerName: 'gluetun-se',
  containerId: 'c0ffee',
  composeService: null,
  state: 'connected',
  stateReason: null,
  problem: null,
  egressNetworkName: 'rebroid-egress-se',
  gatewayIp: '172.30.1.2',
  lastExitIp: '185.65.134.1',
  lastExitCountry: 'SE',
  lastTestedAt: '2026-12-13T10:00:00.000Z',
  deviceCount: 2,
  createdAt: '2026-12-13T09:00:00.000Z',
  updatedAt: '2026-12-13T09:00:00.000Z',
  ...overrides
})

const list: EgressGatewayList = {
  availability: { available: true, reason: null },
  gateways: [
    gateway({}),
    gateway({
      id: 'gw-nl',
      name: 'Netherlands',
      containerName: 'gluetun-nl',
      state: 'tunnel-down',
      stateReason:
        "The VPN container has no default route, so its tunnel is down or still connecting. Check the VPN container's logs; Rebroid reconnects devices when the tunnel is back.",
      egressNetworkName: 'rebroid-egress-nl',
      lastExitIp: null,
      lastExitCountry: null,
      lastTestedAt: null,
      deviceCount: 0
    })
  ]
}

const surfshark = gateway({
  id: 'gw-surfshark',
  name: 'Surfshark',
  containerName: 'torrents-surfshark-1',
  composeService: 'surfshark',
  state: 'setup-required',
  problem: 'route-conflict',
  stateReason:
    "Docker cannot attach network rebroid-egress-0809559347ac to torrents-surfshark-1 while its VPN tunnel is up: the tunnel's route 128.0.0.0/1 via 10.7.7.1 covers every address.",
  egressNetworkName: 'rebroid-egress-0809559347ac',
  gatewayIp: '172.23.0.2',
  lastExitIp: null,
  lastExitCountry: null,
  lastTestedAt: null,
  deviceCount: 1
})

const fakeApi = (): EgressGatewaysApi => ({
  list: vi.fn(() => Promise.resolve(actionOk(list))),
  candidates: vi.fn(() =>
    Promise.resolve(
      actionOk({ containers: [{ id: 'c1', name: 'gluetun-de', image: 'qmcgaw/gluetun:latest', state: 'running' }] })
    )
  ),
  create: vi.fn(input =>
    Promise.resolve(
      actionOk(
        gateway({
          id: 'gw-de',
          ...input,
          state: 'reconnecting',
          lastExitIp: null,
          lastExitCountry: null,
          deviceCount: 0
        })
      )
    )
  ),
  update: vi.fn((id, input) => Promise.resolve(actionOk(gateway({ id, ...input })))),
  remove: vi.fn(() => Promise.resolve(actionOk(undefined))),
  test: vi.fn(() =>
    Promise.resolve(actionOk({ exitIp: '45.83.220.10', country: 'NL', testedAt: '2026-12-13T10:10:00.000Z' }))
  )
})

const row = (name: string) =>
  screen.getAllByRole('row').find(element => within(element).queryByText(name, { exact: true }))!

const openRowAction = async (name: string, action: string) => {
  fireEvent.click(within(row(name)).getByRole('button', { name: 'Open row actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: action }))
}

beforeEach(() => vi.clearAllMocks())

describe('EgressGatewaysPageClient', () => {
  it('lists each gateway with its container, state, last exit IP and device count', () => {
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={fakeApi()}
      />
    )

    expect(screen.getByRole('heading', { name: 'Egress gateways', level: 1 })).toBeVisible()
    const sweden = row('Sweden VPN')
    expect(within(sweden).getByText('gluetun-se')).toBeVisible()
    expect(within(sweden).getByText('Connected')).toBeVisible()
    expect(within(sweden).getByText('185.65.134.1 · Sweden')).toBeVisible()
    expect(within(sweden).getByText('2')).toBeVisible()
    const netherlands = row('Netherlands')
    expect(within(netherlands).getByText('Tunnel down')).toBeVisible()
    expect(within(netherlands).getByText(/no default route/)).toBeVisible()
    expect(within(netherlands).getByText('Not tested')).toBeVisible()
    expect(screen.queryByRole('heading', { name: /Connected|Tunnel down/ })).toBeNull()
  })

  it('says why gateways are unavailable and does not offer to add one', () => {
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, availability: { available: false, reason: 'Firewall enforcement is turned off.' } }}
        api={fakeApi()}
      />
    )
    expect(screen.getByText('Egress gateways are unavailable')).toBeVisible()
    expect(screen.getByText(/Firewall enforcement is turned off\./)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Add gateway' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Open Feature management' })).toHaveAttribute('href', '/platform/features')
  })

  it('points a host that cannot route at the host requirements', () => {
    render(
      <EgressGatewaysPageClient
        initialList={{ gateways: [], availability: { available: false, reason: 'The engine runs rootless.' } }}
        api={fakeApi()}
      />
    )
    expect(screen.getByRole('link', { name: /Host requirements/ })).toHaveAttribute(
      'href',
      expect.stringContaining('egress-gateways.md#host-requirements')
    )
    expect(screen.getByText(/Gateways can be added once this host can route device traffic/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Add gateway' })).toBeNull()
  })

  it('offers to add the first gateway from the empty list', async () => {
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [] }}
        api={fakeApi()}
      />
    )
    const buttons = screen.getAllByRole('button', { name: 'Add gateway' })
    expect(buttons).toHaveLength(2)
    fireEvent.click(buttons[1])
    expect(await screen.findByRole('dialog')).toBeVisible()
  })

  it('adds a gateway on a running container after saying what Rebroid changes', async () => {
    const api = fakeApi()
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Add gateway' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add egress gateway' })
    expect(within(dialog).getByText(/attaches the container to a new egress network/)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Add gateway' })).toBeDisabled()

    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Name/ }), { target: { value: 'Germany' } })
    const picker = await within(dialog).findByRole('combobox', { name: /^Container/ })
    await waitFor(() => expect(picker).not.toHaveAttribute('data-disabled'))
    fireEvent.click(picker)
    const option = await screen.findByRole('option', { name: /gluetun-de/ })
    fireEvent.pointerDown(option)
    fireEvent.click(option)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Add gateway' }))

    await waitFor(() => expect(api.create).toHaveBeenCalledWith({ name: 'Germany', containerName: 'gluetun-de' }))
    expect(await screen.findByText('Germany')).toBeVisible()
    expect(within(row('Germany')).getByText('Reconnecting')).toBeVisible()
  })

  it('tests a gateway on request and shows the exit IP and country it found', async () => {
    const api = fakeApi()
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    expect(api.test).not.toHaveBeenCalled()
    await openRowAction('Netherlands', 'Test connection')

    await waitFor(() => expect(api.test).toHaveBeenCalledWith('gw-nl'))
    expect(await within(row('Netherlands')).findByText('45.83.220.10 · Netherlands')).toBeVisible()
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Netherlands reaches the internet',
        description: 'Exit IP 45.83.220.10 in Netherlands.'
      })
    )
  })

  it('lists the devices that keep a gateway from being deleted', async () => {
    const api = fakeApi()
    vi.mocked(api.remove).mockResolvedValue(
      actionError({
        code: 'conflict',
        message: 'Set these devices to Direct or another gateway before deleting Sweden VPN: Signal, Wallet.',
        devices: [
          { id: 'app-signal', name: 'Signal' },
          { id: 'app-wallet', name: 'Wallet' }
        ]
      })
    )
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    await openRowAction('Sweden VPN', 'Delete…')
    const dialog = await screen.findByRole('dialog', { name: 'Delete Sweden VPN?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete gateway' }))

    const refusal = await screen.findByRole('dialog', { name: 'Sweden VPN is still in use' })
    expect(within(refusal).getByRole('link', { name: 'Signal' })).toHaveAttribute(
      'href',
      '/devices/app-signal?view=network'
    )
    expect(within(refusal).getByRole('link', { name: 'Wallet' })).toBeVisible()
    fireEvent.click(within(refusal).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(within(row('Sweden VPN')).getByText('Connected')).toBeVisible()
  })

  it('deletes an unused gateway and renames another', async () => {
    const api = fakeApi()
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    await openRowAction('Netherlands', 'Delete…')
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Delete Netherlands?' })).getByRole('button', {
        name: 'Delete gateway'
      })
    )
    await waitFor(() => expect(screen.queryByText('Netherlands')).toBeNull())
    expect(api.remove).toHaveBeenCalledWith('gw-nl')

    await openRowAction('Sweden VPN', 'Edit…')
    const edit = await screen.findByRole('dialog', { name: 'Edit Sweden VPN' })
    fireEvent.change(within(edit).getByRole('textbox', { name: /^Name/ }), { target: { value: 'Stockholm' } })
    fireEvent.click(within(edit).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Stockholm')).toBeVisible()
    expect(api.update).toHaveBeenCalledWith('gw-se', { name: 'Stockholm' })
  })

  it('moves a gateway to another container picked by searching, and says what happens to its devices', async () => {
    const api = fakeApi()
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    await openRowAction('Sweden VPN', 'Edit…')
    const edit = await screen.findByRole('dialog', { name: 'Edit Sweden VPN' })
    const picker = await within(edit).findByRole('combobox', { name: /^Container/ })
    await waitFor(() => expect(picker).not.toHaveAttribute('data-disabled'))
    fireEvent.click(picker)
    fireEvent.change(picker, { target: { value: 'qmcgaw' } })
    const option = await screen.findByRole('option', { name: /gluetun-de/ })
    expect(screen.queryByRole('option', { name: /gluetun-se/ })).toBeNull()
    fireEvent.pointerDown(option)
    fireEvent.click(option)

    expect(within(edit).getByText(/never fall back to a direct route/)).toBeVisible()
    fireEvent.click(within(edit).getByRole('button', { name: 'Move gateway' }))

    await waitFor(() => expect(api.update).toHaveBeenCalledWith('gw-se', { containerName: 'gluetun-de' }))
    expect(await within(row('Sweden VPN')).findByText('gluetun-de')).toBeVisible()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sweden VPN now uses gluetun-de' }))
  })

  it('says what to change when Docker cannot attach the network to a running VPN, with a compose snippet', async () => {
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, surfshark] }}
        api={fakeApi()}
      />
    )
    expect(within(row('Surfshark')).getByText('Setup required')).toBeVisible()
    expect(screen.getByText('Surfshark needs a change to its VPN container')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Show setup steps' }))
    const details = await screen.findByRole('dialog', { name: 'Surfshark' })
    const steps = within(details).getByRole('region', { name: 'Setup steps' })
    expect(within(steps).getByText(/external: true/)).toBeVisible()
    expect(within(steps).getByText(/ipv4_address: 172\.23\.0\.2/)).toBeVisible()
    expect(within(steps).getByText('docker compose up -d surfshark', { exact: false })).toBeVisible()
    expect(within(steps).getByRole('button', { name: 'Copy compose snippet' })).toBeVisible()
    expect(within(details).getByText('rebroid-egress-0809559347ac', { selector: 'dd span' })).toBeVisible()
  })

  it('opens a gateway from its row with its state, reason and where its traffic goes', async () => {
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={fakeApi()}
      />
    )
    await openRowAction('Netherlands', 'Details…')
    const details = await screen.findByRole('dialog', { name: 'Netherlands' })
    expect(within(details).getByText(/no default route/)).toBeVisible()
    expect(within(details).getByText('rebroid-egress-nl')).toBeVisible()
    expect(within(details).queryByRole('region', { name: 'Setup steps' })).toBeNull()
  })

  it('shows the error code and reference of a failed test in the toast details', async () => {
    const api = fakeApi()
    vi.mocked(api.test).mockResolvedValue(
      actionError({
        code: 'upstream_unavailable',
        message: 'Netherlands cannot be tested yet.',
        requestId: 'req-7'
      })
    )
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    await openRowAction('Netherlands', 'Test connection')
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ errorCode: 'upstream_unavailable', requestId: 'req-7', variant: 'danger' })
      )
    )
  })
})
