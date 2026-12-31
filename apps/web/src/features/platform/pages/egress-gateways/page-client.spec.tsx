// @vitest-environment jsdom

import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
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

/** Opens Complete setup on the page's setup notice and chooses Attach for me. */
const startAttach = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Complete setup' }))
  const details = await screen.findByRole('dialog', { name: 'Surfshark' })
  fireEvent.click(within(details).getByRole('button', { name: 'Attach for me' }))
}

beforeEach(() => vi.clearAllMocks())

describe('EgressGatewaysPageClient', () => {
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
})
