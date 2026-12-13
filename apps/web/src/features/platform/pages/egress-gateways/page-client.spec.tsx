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
  renameEgressGatewayAction: vi.fn(),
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
  state: 'connected',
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
      lastExitIp: null,
      lastExitCountry: null,
      lastTestedAt: null,
      deviceCount: 0
    })
  ]
}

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
  rename: vi.fn((id, name) => Promise.resolve(actionOk(gateway({ id, name })))),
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

    await openRowAction('Sweden VPN', 'Rename…')
    const rename = await screen.findByRole('dialog', { name: 'Rename Sweden VPN' })
    fireEvent.change(within(rename).getByRole('textbox', { name: /^Name/ }), { target: { value: 'Stockholm' } })
    fireEvent.click(within(rename).getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('Stockholm')).toBeVisible()
    expect(api.rename).toHaveBeenCalledWith('gw-se', 'Stockholm')
  })
})
