// @vitest-environment jsdom

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from '@/hooks/use-toast'
import { listEgressGatewayCandidatesAction } from '@/server/orchestrator/egress-gateways/actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { filterGridByText } from '@/shared/testing/filter-grid-by-text'
import { QueryClientWrapper } from '@/shared/testing/query-client-wrapper'
import { EgressGatewaysPage, EgressGatewaysPageClient } from './page-client'
import type { EgressGatewaysApi } from './egress-gateways-api'
import type { ActionResult } from '@/shared/actions/action-result'
import type { EgressGateway, EgressGatewayExitIpTest, EgressGatewayList } from '@/shared/contracts/egress-gateways'
import type { PageRead } from '@/shared/model/streamed'

vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/server/orchestrator/egress-gateways/actions', () => ({
  listEgressGatewaysAction: vi.fn(),
  listEgressGatewayCandidatesAction: vi.fn(),
  createEgressGatewayAction: vi.fn(),
  updateEgressGatewayAction: vi.fn(),
  deleteEgressGatewayAction: vi.fn(),
  deleteEgressGatewaysAction: vi.fn(),
  testEgressGatewayAction: vi.fn(),
  testEgressGatewaysAction: vi.fn(),
  getEgressGatewayAttachPlanAction: vi.fn(),
  attachEgressGatewayAction: vi.fn(),
  rebuildEgressGatewayAction: vi.fn(),
  rebuildEgressGatewaysAction: vi.fn()
}))
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  usePathname: () => '/admin/networking/egress-gateways',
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
  composeNetworks: [],
  keepAttached: false,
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
  composeNetworks: [{ name: 'network0', external: false }],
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

const fakeSingleApi = (): Omit<EgressGatewaysApi, 'removeMany' | 'testMany' | 'rebuildMany'> => ({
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
  ),
  attachPlan: vi.fn(() => Promise.resolve(actionOk(surfsharkPlan))),
  attach: vi.fn((id, input) =>
    Promise.resolve(
      actionOk({
        status: 'done' as const,
        result: {
          gateway: {
            ...surfshark,
            id,
            state: 'reconnecting' as const,
            problem: null,
            keepAttached: !!input.keepAttached
          },
          method: 'route-split' as const,
          restarted: [],
          notRestarted: []
        }
      })
    )
  ),
  rebuild: vi.fn(id =>
    Promise.resolve(
      actionOk({
        status: 'done' as const,
        result: {
          gateway: { ...list.gateways[0], id, state: 'reconnecting' as const },
          method: 'none' as const,
          restarted: [],
          notRestarted: []
        }
      })
    )
  )
})

/** Answers each bulk call with what the fake would answer for every gateway on its own. */
const fakeApi = (): EgressGatewaysApi => {
  const api = fakeSingleApi()
  return {
    ...api,
    removeMany: vi.fn(async ids => actionOk(await Promise.all(ids.map(api.remove)))),
    testMany: vi.fn(async ids => actionOk(await Promise.all(ids.map(api.test)))),
    rebuildMany: vi.fn(async ids => actionOk(await Promise.all(ids.map((id: string) => api.rebuild(id, {})))))
  }
}

const surfsharkPlan = {
  containerName: 'torrents-surfshark-1',
  containerFound: true,
  dependents: [
    { id: 'tx', name: 'torrents-transmission-1', running: true },
    { id: 'so', name: 'torrents-sonarr-1', running: true },
    { id: 'ra', name: 'torrents-radarr-1', running: true },
    { id: 'pr', name: 'torrents-prowlarr-1', running: false }
  ],
  egressNetworkName: 'rebroid-egress-0809559347ac',
  networkProblem: null
}

const row = (name: string) =>
  screen.getAllByRole('row').find(element => within(element).queryByText(name, { exact: true }))!

const openRowAction = async (name: string, action: string) => {
  fireEvent.click(within(row(name)).getByRole('button', { name: 'Open row actions' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: action }))
}

/** A test the caller finishes, to act while it is still running. */
const pendingTest = () => {
  let finish!: () => void
  const result = new Promise<ActionResult<EgressGatewayExitIpTest>>(resolve => {
    finish = () => resolve(actionOk({ exitIp: '45.83.220.10', country: 'NL', testedAt: '2026-12-13T10:10:00.000Z' }))
  })
  return { result, finish }
}

/** Opens Complete setup on the page's setup notice and chooses Attach for me. */
const startAttach = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Complete setup' }))
  const details = await screen.findByRole('dialog', { name: 'Surfshark' })
  fireEvent.click(within(details).getByRole('button', { name: 'Attach for me' }))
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
    expect(screen.getByRole('link', { name: 'Open Features' })).toHaveAttribute('href', '/admin/system/features')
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
    expect(screen.getByText(/This host isn't ready to route device traffic/)).toBeVisible()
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
          { id: 'app-wallet', name: 'Wallet' },
          { id: 'template-kiosk', name: 'Kiosk', kind: 'workspace' }
        ]
      })
    )
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    await openRowAction('Sweden VPN', 'Delete gateway')
    const dialog = await screen.findByRole('dialog', { name: 'Delete Sweden VPN?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete gateway' }))

    const refusal = await screen.findByRole('dialog', { name: 'Sweden VPN is still in use' })
    expect(within(refusal).getByRole('link', { name: 'Signal' })).toHaveAttribute(
      'href',
      '/machines/android/app-signal/network'
    )
    expect(within(refusal).getByRole('link', { name: 'Wallet' })).toBeVisible()
    expect(within(refusal).getByRole('link', { name: 'Kiosk' })).toHaveAttribute(
      'href',
      '/admin/workspaces/templates/template-kiosk'
    )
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
    await openRowAction('Netherlands', 'Delete gateway')
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Delete Netherlands?' })).getByRole('button', {
        name: 'Delete gateway'
      })
    )
    await waitFor(() => expect(screen.queryByText('Netherlands')).toBeNull())
    expect(api.remove).toHaveBeenCalledWith('gw-nl')

    await openRowAction('Sweden VPN', 'Edit gateway')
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
    await openRowAction('Sweden VPN', 'Edit gateway')
    const edit = await screen.findByRole('dialog', { name: 'Edit Sweden VPN' })
    const picker = await within(edit).findByRole('combobox', { name: /^Container/ })
    await waitFor(() => expect(picker).not.toHaveAttribute('data-disabled'))
    fireEvent.click(picker)
    fireEvent.change(picker, { target: { value: 'qmcgaw' } })
    const option = await screen.findByRole('option', { name: /gluetun-de/ })
    expect(screen.queryByRole('option', { name: /gluetun-se/ })).toBeNull()
    fireEvent.pointerDown(option)
    fireEvent.click(option)

    fireEvent.click(within(edit).getByRole('button', { name: 'Move gateway' }))
    const confirm = await screen.findByRole('dialog', { name: 'Move Sweden VPN to gluetun-de?' })
    expect(within(confirm).getByText(/Its 2 devices have no internet until gluetun-de connects/)).toBeVisible()
    expect(api.update).not.toHaveBeenCalled()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Move gateway' }))

    await waitFor(() => expect(api.update).toHaveBeenCalledWith('gw-se', { containerName: 'gluetun-de' }))
    expect(await within(row('Sweden VPN')).findByText('gluetun-de')).toBeVisible()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sweden VPN now uses gluetun-de' }))
  })

  it('shows why a move failed in its confirmation, and in the form once that is closed', async () => {
    const api = fakeApi()
    vi.mocked(api.update).mockResolvedValueOnce(
      actionError({ code: 'upstream_unavailable', message: 'Docker did not answer in time.' })
    )
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    await openRowAction('Sweden VPN', 'Edit gateway')
    const edit = await screen.findByRole('dialog', { name: 'Edit Sweden VPN' })
    const picker = await within(edit).findByRole('combobox', { name: /^Container/ })
    await waitFor(() => expect(picker).not.toHaveAttribute('data-disabled'))
    fireEvent.click(picker)
    fireEvent.change(picker, { target: { value: 'gluetun-de' } })
    const option = await screen.findByRole('option', { name: /gluetun-de/ })
    fireEvent.pointerDown(option)
    fireEvent.click(option)
    fireEvent.click(within(edit).getByRole('button', { name: 'Move gateway' }))
    const confirm = await screen.findByRole('dialog', { name: 'Move Sweden VPN to gluetun-de?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Move gateway' }))

    expect(await within(confirm).findByText(/Docker did not answer in time/)).toBeVisible()
    expect(within(edit).queryByText(/Docker did not answer in time/)).toBeNull()
    fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    expect(await within(edit).findByText(/Docker did not answer in time/)).toBeInTheDocument()
  })

  it('completes setup inside the details: Attach for me, or attach manually with the compose snippet', async () => {
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, surfshark] }}
        api={fakeApi()}
      />
    )
    expect(within(row('Surfshark')).getByText('Setup required')).toBeVisible()
    expect(screen.getByText('Surfshark needs a change to its VPN container')).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    const details = await screen.findByRole('dialog', { name: 'Surfshark' })
    expect(within(details).queryByText(/external: true/)).toBeNull()
    fireEvent.click(within(details).getByRole('button', { name: 'Complete setup' }))

    const choices = within(details).getByRole('region', { name: 'Setup choices' })
    expect(within(choices).getByRole('button', { name: 'Attach for me' })).toBeEnabled()
    fireEvent.click(within(choices).getByRole('button', { name: 'Attach manually' }))

    const snippet = within(details).getByText(/external: true/)
    expect(snippet.textContent).toContain(
      '      network0: {}\n      rebroid-egress-0809559347ac:\n        ipv4_address: 172.23.0.2'
    )
    expect(within(details).getByText('docker compose up -d surfshark', { exact: false })).toBeVisible()
    expect(within(details).getByRole('button', { name: 'Copy compose snippet' })).toBeVisible()

    fireEvent.click(within(details).getByRole('button', { name: 'Back' }))
    expect(within(details).getByRole('region', { name: 'Setup choices' })).toBeVisible()
    fireEvent.click(within(details).getByRole('button', { name: 'Back' }))
    expect(within(details).getByText('rebroid-egress-0809559347ac', { selector: 'dd code' })).toBeVisible()
  })

  it('attaches manually only when Rebroid cannot attach', async () => {
    render(
      <EgressGatewaysPageClient
        initialList={{
          availability: { available: false, reason: 'Egress gateways are turned off.' },
          gateways: [...list.gateways, surfshark]
        }}
        api={fakeApi()}
      />
    )
    expect(screen.getByText(/Rebroid cannot attach it while egress gateways are unavailable/)).toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Complete setup' }))
    const details = await screen.findByRole('dialog', { name: 'Surfshark' })
    const choices = within(details).getByRole('region', { name: 'Setup choices' })
    expect(within(choices).getByRole('button', { name: 'Attach for me' })).toBeDisabled()
    fireEvent.click(within(choices).getByRole('button', { name: 'Attach manually' }))
    expect(within(details).getByText(/external: true/)).toBeVisible()
    expect(within(details).getByRole('button', { name: 'Copy compose snippet' })).toBeVisible()
  })

  it('shows a gateway reason in full in its details', async () => {
    const reason =
      "Docker cannot attach network rebroid-egress-0809559347ac to torrents-surfshark-1 while its VPN tunnel is up. Use Attach for me: Rebroid adjusts the tunnel's routes for a moment."
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, { ...surfshark, stateReason: reason }] }}
        api={fakeApi()}
      />
    )
    fireEvent.click(screen.getByRole('button', { name: 'Details' }))
    const details = await screen.findByRole('dialog', { name: 'Surfshark' })
    expect(within(details).getByText(reason)).toBeVisible()
  })

  it('attaches without a restart after a confirmation and can keep the container attached', async () => {
    const api = fakeApi()
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, surfshark] }}
        api={api}
      />
    )
    await startAttach()
    const dialog = await screen.findByRole('dialog', { name: 'Attach torrents-surfshark-1 to its egress network?' })
    expect(within(dialog).getByText(/adjusts torrents-surfshark-1's tunnel routes for a moment/)).toBeVisible()
    expect(within(dialog).getByText(/Nothing restarts/)).toBeVisible()
    expect(within(dialog).queryByText('torrents-transmission-1')).toBeNull()
    fireEvent.click(within(dialog).getByRole('checkbox'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Attach network' }))

    await waitFor(() => expect(api.attach).toHaveBeenCalledWith('gw-surfshark', { keepAttached: true }))
    expect(await within(row('Surfshark')).findByText('Reconnecting')).toBeVisible()
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'torrents-surfshark-1 attached',
        description: expect.stringContaining('nothing was restarted')
      })
    )
  })

  it('offers a restart that lists every container sharing the network only when attaching without one fails', async () => {
    const api = fakeApi()
    vi.mocked(api.attach)
      .mockResolvedValueOnce(actionOk({ status: 'restart-needed' }))
      .mockResolvedValueOnce(
        actionOk({
          status: 'done',
          result: {
            gateway: { ...surfshark, state: 'reconnecting', problem: null },
            method: 'restart',
            restarted: ['torrents-transmission-1', 'torrents-sonarr-1'],
            notRestarted: [{ name: 'torrents-radarr-1', reason: 'Container is paused.' }]
          }
        })
      )
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, surfshark] }}
        api={api}
      />
    )
    await startAttach()
    const dialog = await screen.findByRole('dialog', { name: 'Attach torrents-surfshark-1 to its egress network?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Attach network' }))

    const restart = await screen.findByRole('dialog', { name: 'Restart torrents-surfshark-1 to attach the network?' })
    expect(within(restart).getByText(/Choose Restart and attach to let Rebroid restart/)).toBeVisible()
    expect(within(restart).getByText(/The VPN drops for a moment/)).toBeVisible()
    // The prompt reads the containers again, as they may have changed since the dialog opened.
    const shared = await within(restart).findByRole('list', { name: 'Containers that share its network' })
    expect(api.attachPlan).toHaveBeenCalledTimes(2)
    expect(
      within(shared)
        .getAllByRole('listitem')
        .map(item => item.textContent)
    ).toEqual([
      'torrents-transmission-1Restarts',
      'torrents-sonarr-1Restarts',
      'torrents-radarr-1Restarts',
      'torrents-prowlarr-1Stopped, left alone'
    ])
    fireEvent.click(within(restart).getByRole('button', { name: 'Restart and attach' }))

    await waitFor(() => expect(api.attach).toHaveBeenLastCalledWith('gw-surfshark', { restart: true }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({
          variant: 'warning',
          description: expect.stringContaining(
            'Restarted torrents-transmission-1, torrents-sonarr-1. Could not restart torrents-radarr-1: restart it yourself.'
          )
        })
      )
    )
    // The reason comes from Docker, so it stays out of the page.
    expect(vi.mocked(toast).mock.calls.at(-1)?.[0].description).not.toContain('paused')
  })

  it('saves nothing when the restart is declined, Keep attached included', async () => {
    const api = fakeApi()
    vi.mocked(api.attach).mockResolvedValue(actionOk({ status: 'restart-needed' }))
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, surfshark] }}
        api={api}
      />
    )
    await startAttach()
    const dialog = await screen.findByRole('dialog', { name: 'Attach torrents-surfshark-1 to its egress network?' })
    expect(within(dialog).getByText(/This setting is saved after torrents-surfshark-1 is attached/)).toBeVisible()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Keep attached' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Attach network' }))

    const restart = await screen.findByRole('dialog', { name: 'Restart torrents-surfshark-1 to attach the network?' })
    fireEvent.click(within(restart).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    expect(api.attach).toHaveBeenCalledTimes(1)
    expect(api.attach).toHaveBeenCalledWith('gw-surfshark', { keepAttached: true })
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'torrents-surfshark-1 was not restarted',
        description: 'The network is not attached and Keep attached stays off.'
      })
    )
    expect(within(row('Surfshark')).getByText('Setup required')).toBeVisible()
  })

  it('says when the containers sharing the network cannot be listed and reads them again on request', async () => {
    const api = fakeApi()
    vi.mocked(api.attach).mockResolvedValue(actionOk({ status: 'restart-needed' }))
    vi.mocked(api.attachPlan)
      .mockResolvedValueOnce(actionOk(surfsharkPlan))
      .mockResolvedValueOnce(
        actionError({ code: 'upstream_unavailable', message: 'Could not check the VPN container.' })
      )
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, surfshark] }}
        api={api}
      />
    )
    await startAttach()
    const dialog = await screen.findByRole('dialog', { name: 'Attach torrents-surfshark-1 to its egress network?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Attach network' }))

    const restart = await screen.findByRole('dialog', { name: 'Restart torrents-surfshark-1 to attach the network?' })
    expect(await within(restart).findByText('Could not list the containers that share its network')).toBeVisible()
    expect(within(restart).queryByText(/Looking for containers/)).toBeNull()
    expect(within(restart).getByRole('button', { name: 'Restart and attach' })).toBeDisabled()

    fireEvent.click(within(restart).getByRole('button', { name: 'Try again' }))
    expect(await within(restart).findByRole('list', { name: 'Containers that share its network' })).toBeVisible()
    expect(within(restart).getByRole('button', { name: 'Restart and attach' })).toBeEnabled()
    expect(api.attachPlan).toHaveBeenCalledTimes(3)
  })

  it('refreshes the gateway after an attach that timed out before it allows another try', async () => {
    const api = fakeApi()
    let finishRefresh = () => {}
    vi.mocked(api.list).mockImplementation(
      () =>
        new Promise(resolve => {
          finishRefresh = () =>
            resolve(
              actionOk({
                ...list,
                gateways: [...list.gateways, { ...surfshark, state: 'reconnecting', problem: null }]
              })
            )
        })
    )
    vi.mocked(api.attach).mockResolvedValue(
      actionError({
        code: 'upstream_unavailable',
        status: 503,
        message: 'Docker did not finish attaching torrents-surfshark-1 in time.'
      })
    )
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, surfshark] }}
        api={api}
      />
    )
    await startAttach()
    const dialog = await screen.findByRole('dialog', { name: 'Attach torrents-surfshark-1 to its egress network?' })
    const confirm = within(dialog).getByRole('button', { name: 'Attach network' })
    fireEvent.click(confirm)
    fireEvent.click(confirm)

    expect(await within(dialog).findByText('The attach may still be finishing')).toBeVisible()
    expect(within(dialog).getByText(/Checking the gateway/)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Attach network' })).toBeDisabled()
    expect(api.list).toHaveBeenCalled()

    finishRefresh()
    expect(await within(dialog).findByText(/Surfshark now shows Reconnecting/)).toBeVisible()
    expect(within(dialog).getByRole('button', { name: 'Attach network' })).toBeEnabled()
    expect(api.attach).toHaveBeenCalledTimes(1)
    expect(within(dialog).queryByRole('alert')).toBeNull()
  })

  it('rebuilds a gateway from its row menu after saying what Rebroid recreates', async () => {
    const api = fakeApi()
    vi.mocked(api.attachPlan).mockResolvedValue(
      actionOk({
        ...surfsharkPlan,
        containerName: 'gluetun-se',
        dependents: [],
        egressNetworkName: 'rebroid-egress-se',
        networkProblem: 'Network rebroid-egress-se has no fixed subnet.'
      })
    )
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    await openRowAction('Sweden VPN', 'Rebuild gateway')
    const dialog = await screen.findByRole('dialog', { name: 'Rebuild Sweden VPN?' })
    expect(within(dialog).getByText(/removes the egress adapter/)).toBeVisible()
    expect(within(dialog).getByText(/Its 2 devices lose internet for a moment/)).toBeVisible()
    expect(await within(dialog).findByText('Network rebroid-egress-se has no fixed subnet.')).toBeVisible()
    expect(within(dialog).queryByRole('checkbox')).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rebuild gateway' }))

    await waitFor(() => expect(api.rebuild).toHaveBeenCalledWith('gw-se', {}))
    expect(await within(row('Sweden VPN')).findByText('Reconnecting')).toBeVisible()
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Sweden VPN rebuilt' }))
  })

  it('turns on Keep attached from the edit dialog and says saving restarts and attaches nothing now', async () => {
    const api = fakeApi()
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, surfshark] }}
        api={api}
      />
    )
    await openRowAction('Surfshark', 'Edit gateway')
    const edit = await screen.findByRole('dialog', { name: 'Edit Surfshark' })
    fireEvent.click(within(edit).getByRole('checkbox'))
    expect(within(edit).getByText('Saving does not attach torrents-surfshark-1')).toBeVisible()
    expect(within(edit).getByText(/Saving won't restart the container/)).toBeVisible()
    expect(within(edit).getByText(/Rebroid restarts torrents-surfshark-1 and the containers that share/)).toBeVisible()
    fireEvent.click(within(edit).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.update).toHaveBeenCalledWith('gw-surfshark', { keepAttached: true }))
  })

  it('opens a gateway from its row with its state, reason and where its traffic goes', async () => {
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={fakeApi()}
      />
    )
    await openRowAction('Netherlands', 'View details')
    const details = await screen.findByRole('dialog', { name: 'Netherlands' })
    expect(within(details).getByText(/no default route/)).toBeVisible()
    expect(within(details).getByText('rebroid-egress-nl')).toBeVisible()
    expect(within(details).queryByRole('button', { name: 'Complete setup' })).toBeNull()
    // Without permission to open runtime containers, the container is plain text.
    expect(within(details).queryByRole('link', { name: 'gluetun-nl' })).toBeNull()
  })

  it('links the container to its runtime page for someone who may open it', async () => {
    render(
      <EgressGatewaysPageClient
        initialList={list}
        canViewContainers
        api={fakeApi()}
      />
    )
    await openRowAction('Sweden VPN', 'View details')
    const details = await screen.findByRole('dialog', { name: 'Sweden VPN' })
    expect(within(details).getByRole('link', { name: 'gluetun-se' })).toHaveAttribute(
      'href',
      '/admin/docker/containers/local/c0ffee'
    )
  })

  it('does not bring back a gateway deleted while its test was running', async () => {
    const api = fakeApi()
    const test = pendingTest()
    vi.mocked(api.test).mockReturnValue(test.result)
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    await openRowAction('Netherlands', 'Test connection')
    expect(await within(row('Netherlands')).findByText('Testing…')).toBeVisible()
    await openRowAction('Netherlands', 'Delete gateway')
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Delete Netherlands?' })).getByRole('button', {
        name: 'Delete gateway'
      })
    )
    await waitFor(() => expect(screen.queryByText('Netherlands')).toBeNull())

    test.finish()
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Netherlands reaches the internet' }))
    )
    expect(screen.queryByText('Netherlands')).toBeNull()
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

it('takes an addition before the list is read, and has the list when it comes', async () => {
  vi.mocked(listEgressGatewayCandidatesAction).mockResolvedValue(actionOk({ containers: [] }))
  const read = Promise.withResolvers<PageRead<EgressGatewayList>>()
  render(<EgressGatewaysPage source={{ pending: read.promise }} />, { wrapper: QueryClientWrapper })
  fireEvent.click(screen.getByRole('button', { name: 'Add gateway' }))
  expect(await screen.findByRole('dialog', { name: 'Add egress gateway' })).toBeVisible()
  await act(async () => read.resolve({ ok: true, data: list }))
  expect(await screen.findByText('Sweden VPN')).toBeInTheDocument()
  expect(screen.getByRole('dialog', { name: 'Add egress gateway' })).toBeVisible()
})

it('orders gateways by name first, and by how much their state needs attention from the header', () => {
  render(
    <EgressGatewaysPageClient
      initialList={{ ...list, gateways: [...list.gateways, surfshark] }}
      api={fakeApi()}
    />
  )
  const names = () =>
    screen
      .getAllByRole('row')
      .flatMap(element => within(element).queryByText(/^(Netherlands|Surfshark|Sweden VPN)$/)?.textContent ?? [])
  expect(names()).toEqual(['Netherlands', 'Surfshark', 'Sweden VPN'])
  fireEvent.click(screen.getByRole('button', { name: 'State' }))
  expect(names()).toEqual(['Surfshark', 'Netherlands', 'Sweden VPN'])
  fireEvent.click(screen.getByRole('button', { name: 'State' }))
  expect(names()).toEqual(['Sweden VPN', 'Netherlands', 'Surfshark'])
})

describe('EgressGatewaysPageClient bulk actions', () => {
  const germany = gateway({
    id: 'gw-de',
    name: 'Germany',
    containerName: 'gluetun-de',
    egressNetworkName: 'rebroid-egress-de',
    deviceCount: 0
  })

  const selectRows = (...names: string[]) => {
    for (const name of names) fireEvent.click(within(row(name)).getByRole('checkbox', { name: 'Select row' }))
  }
  const isSelected = (name: string) => within(row(name)).getByRole('checkbox', { name: 'Select row' })

  it('deletes only the selected gateways no device uses, after a confirmation that says which stay', async () => {
    const api = fakeApi()
    vi.mocked(api.remove).mockImplementation(id =>
      Promise.resolve(
        id === 'gw-de' ? actionError({ code: 'conflict', message: 'Germany is busy.' }) : actionOk(undefined)
      )
    )
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, germany] }}
        api={api}
      />
    )
    selectRows('Sweden VPN', 'Netherlands', 'Germany')
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    const dialog = await screen.findByRole('dialog', { name: 'Delete 2 gateways?' })
    expect(within(dialog).getByText(/1 selected gateway is still used by devices, so it is not deleted/)).toBeVisible()
    const targets = within(dialog).getByRole('list', { name: 'Gateways to delete' })
    expect(within(targets).getByText('Netherlands')).toBeVisible()
    expect(within(targets).queryByText('Sweden VPN')).toBeNull()
    expect(api.removeMany).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete gateways' }))

    await waitFor(() => expect(screen.queryByText('Netherlands')).toBeNull())
    expect(vi.mocked(api.removeMany).mock.calls.map(([ids]) => ids.toSorted())).toEqual([['gw-de', 'gw-nl']])
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Some gateways could not be deleted',
        description: '1 succeeded, 1 failed. It changed or is in use. Refresh and try again. Germany is busy.',
        variant: 'danger'
      })
    )
    expect(isSelected('Germany')).toBeChecked()
    expect(isSelected('Sweden VPN')).toBeChecked()
  })

  it('deletes only the selected gateways the search still shows', async () => {
    const api = fakeApi()
    vi.mocked(api.remove).mockResolvedValue(actionOk(undefined))
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, germany] }}
        api={api}
      />
    )
    selectRows('Netherlands', 'Germany')
    await filterGridByText('Germany')
    expect(screen.queryByText('Netherlands')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))

    const dialog = await screen.findByRole('dialog', { name: 'Delete Germany?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete gateway' }))
    await waitFor(() => expect(api.removeMany).toHaveBeenCalledExactlyOnceWith(['gw-de']))

    await filterGridByText('')
    expect(isSelected('Netherlands')).not.toBeChecked()
  })

  it('rebuilds the selected gateways from the row menu without restarting a VPN container', async () => {
    const api = fakeApi()
    vi.mocked(api.rebuild).mockImplementation(id =>
      Promise.resolve(
        id === 'gw-nl'
          ? actionOk({ status: 'restart-needed' as const })
          : actionOk({
              status: 'done' as const,
              result: {
                gateway: { ...list.gateways[0], state: 'reconnecting' as const },
                method: 'none' as const,
                restarted: [],
                notRestarted: []
              }
            })
      )
    )
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    selectRows('Sweden VPN', 'Netherlands')
    fireEvent.contextMenu(row('Sweden VPN'))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rebuild selected (2)' }))

    const dialog = await screen.findByRole('dialog', { name: 'Rebuild 2 gateways?' })
    expect(within(dialog).getByText(/does not restart a VPN container here/)).toBeVisible()
    expect(api.rebuildMany).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rebuild gateways' }))

    await waitFor(() => expect(api.rebuildMany).toHaveBeenCalledOnce())
    expect(vi.mocked(api.rebuildMany).mock.calls[0][0].toSorted()).toEqual(['gw-nl', 'gw-se'])
    expect(await within(row('Sweden VPN')).findByText('Reconnecting')).toBeVisible()
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Some gateways could not be rebuilt',
        description: expect.stringContaining('Netherlands needs a restart of gluetun-nl'),
        variant: 'danger'
      })
    )
    await waitFor(() => expect(isSelected('Sweden VPN')).not.toBeChecked())
    expect(isSelected('Netherlands')).toBeChecked()
  })

  it('tests only the selected gateways that can be tested, with one summary', async () => {
    const api = fakeApi()
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [...list.gateways, gateway({ ...germany, state: 'failed' })] }}
        api={api}
      />
    )
    selectRows('Netherlands', 'Germany')
    const test = screen.getByRole('button', { name: 'Test' })
    expect(test).toHaveAttribute('title', expect.stringContaining('1 selected gateway is stopped, failed'))
    fireEvent.click(test)

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Selected gateways reach the internet' }))
    )
    expect(api.testMany).toHaveBeenCalledExactlyOnceWith(['gw-nl'])
    expect(within(row('Netherlands')).getByText('45.83.220.10 · Netherlands')).toBeVisible()
    expect(isSelected('Netherlands')).not.toBeChecked()
    expect(isSelected('Germany')).toBeChecked()
  })

  it('keeps the single-row actions and details of a gateway a bulk test is testing from starting more work', async () => {
    const api = fakeApi()
    const test = pendingTest()
    vi.mocked(api.test).mockReturnValue(test.result)
    render(
      <EgressGatewaysPageClient
        initialList={list}
        api={api}
      />
    )
    selectRows('Netherlands')
    fireEvent.click(screen.getByRole('button', { name: 'Test' }))
    expect(await within(row('Netherlands')).findByText('Testing…')).toBeVisible()
    expect(within(row('Netherlands')).getByRole('button', { name: 'Test Netherlands' })).toBeDisabled()
    expect(within(row('Sweden VPN')).getByRole('button', { name: 'Test Sweden VPN' })).toBeEnabled()

    fireEvent.click(within(row('Netherlands')).getByRole('button', { name: 'Open row actions' }))
    for (const action of ['Test connection', 'Rebuild gateway', 'Delete gateway'])
      expect(await screen.findByRole('menuitem', { name: action })).toHaveAttribute('aria-disabled', 'true')
    fireEvent.click(screen.getByRole('menuitem', { name: 'View details' }))

    const details = await screen.findByRole('dialog', { name: 'Netherlands' })
    expect(within(details).getByRole('button', { name: 'Testing…' })).toBeDisabled()
    expect(within(details).getByRole('button', { name: 'Rebuild gateway' })).toBeDisabled()

    test.finish()
    await waitFor(() => expect(within(details).getByRole('button', { name: 'Test connection' })).toBeEnabled())
    expect(api.testMany).toHaveBeenCalledOnce()
  })

  it('updates each rebuilt gateway when its answer arrives, before the rest are rebuilt', async () => {
    const api = fakeApi()
    const rest = Promise.withResolvers<Awaited<ReturnType<EgressGatewaysApi['rebuildMany']>>>()
    vi.mocked(api.rebuildMany)
      .mockImplementationOnce(async ([first]) => actionOk([await api.rebuild(first, {})]))
      .mockReturnValueOnce(rest.promise)
    render(
      <EgressGatewaysPageClient
        initialList={{ ...list, gateways: [list.gateways[0], germany] }}
        api={api}
      />
    )
    selectRows('Sweden VPN', 'Germany')
    fireEvent.contextMenu(row('Sweden VPN'))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rebuild selected (2)' }))
    const dialog = await screen.findByRole('dialog', { name: 'Rebuild 2 gateways?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Rebuild gateways' }))

    await waitFor(() => expect(api.rebuildMany).toHaveBeenCalledTimes(2))
    const [[both], [left]] = vi.mocked(api.rebuildMany).mock.calls
    expect(left).toEqual(both.slice(1))
    await waitFor(() => expect(screen.getAllByText('Reconnecting')).toHaveLength(1))
    expect(toast).not.toHaveBeenCalled()

    rest.resolve(actionError({ code: 'upstream_unavailable', message: 'Docker did not answer.' }))
    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ description: expect.stringContaining('1 succeeded, 1 failed.') })
      )
    )
  })
})
