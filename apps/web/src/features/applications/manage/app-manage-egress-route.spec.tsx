import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EgressRouteApiProvider,
  type EgressRouteApi
} from '@/features/applications/components/egress-route/egress-route-api'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { toast } from '@/hooks/use-toast'
import { updateNetworkPolicyAction } from '@/server/orchestrator/applications/actions/configuration/network-policy-actions'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { applicationPreview } from '@/shared/testing/application-preview'
import { AppManageNetworkPolicySettings } from './app-manage-network-policy-settings'
import type { AndroidApplication, AndroidEgressRoute } from '@/shared/contracts/application'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn() }))
vi.mock('@/lib/http/bff', () => ({ getBff: vi.fn() }))
vi.mock('@/server/orchestrator/applications/actions/configuration/network-policy-actions', () => ({
  applyNetworkPolicyAction: vi.fn(),
  updateNetworkPolicyAction: vi.fn()
}))
vi.mock('@/server/orchestrator/applications/actions/configuration/egress-route-actions', () => ({
  setEgressRouteAction: vi.fn()
}))
vi.mock('@/server/orchestrator/egress-gateways/options-actions', () => ({
  listEgressGatewayOptionsAction: vi.fn()
}))

const sweden: AndroidEgressRoute = { gatewayId: 'gw-se', gatewayName: 'Sweden VPN', state: 'connected' }
const options = [
  { id: 'gw-se', name: 'Sweden VPN', state: 'connected' },
  { id: 'gw-nl', name: 'Netherlands', state: 'tunnel-down' }
] as const

const withRoute = (egressRoute: AndroidEgressRoute | null, running = false): AndroidApplication => ({
  ...applicationPreview,
  egressRoute,
  status: { ...applicationPreview.status, currentStatus: running ? 'running' : 'stopped' }
})

const renderRoute = ({
  device = withRoute(null),
  editable = true,
  canManageGateways = false,
  setRoute = vi.fn<EgressRouteApi['setRoute']>(),
  listOptions = () => Promise.resolve(actionOk([...options]))
}: {
  device?: AndroidApplication
  editable?: boolean
  canManageGateways?: boolean
  setRoute?: EgressRouteApi['setRoute']
  listOptions?: EgressRouteApi['listOptions']
} = {}) => {
  const onUpdated = vi.fn()
  const api: EgressRouteApi = { listOptions, setRoute }
  render(
    <EgressRouteApiProvider value={api}>
      <AppManageNetworkPolicySettings
        app={mapAndroidApplicationToAppDefinition(device)}
        canUseInternet
        egressRoute={{ editable, canManageGateways }}
        onUpdated={onUpdated}
      />
    </EgressRouteApiProvider>
  )
  return { onUpdated, setRoute }
}

const routeSection = () => screen.getByRole('region', { name: 'Internet route' })

const chooseGateway = async (name: string) => {
  fireEvent.click(screen.getByRole('radio', { name: /Through an egress gateway/ }))
  fireEvent.click(await within(routeSection()).findByRole('button', { name: /^(Change|Choose) gateway$/ }))
  fireEvent.click(await screen.findByRole('menuitemradio', { name: new RegExp(name) }))
  await waitFor(() => expect(within(routeSection()).getByText(name)).toBeVisible())
}

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

describe('Internet route on the Network tab', () => {
  beforeEach(() => vi.resetAllMocks())

  it('routes a device through a gateway when the change is saved', async () => {
    const setRoute = vi.fn<EgressRouteApi['setRoute']>().mockResolvedValue(actionOk(withRoute(sweden, true)))
    const { onUpdated } = renderRoute({ device: withRoute(null, true), setRoute })
    expect(screen.getByRole('radio', { name: /Direct/ })).toBeChecked()
    expect(routeSection()).toHaveTextContent("addresses on the host's local networks always use a direct connection")

    await chooseGateway('Netherlands')
    expect(routeSection()).toHaveTextContent('Open connections drop when you switch')
    save()

    await waitFor(() => expect(onUpdated).toHaveBeenCalledWith(expect.objectContaining({ egressRoute: sweden })))
    expect(setRoute).toHaveBeenCalledExactlyOnceWith(applicationPreview.id, 'gw-nl')
    expect(updateNetworkPolicyAction).not.toHaveBeenCalled()
  })

  it('sends a routed device Direct again', async () => {
    const setRoute = vi.fn<EgressRouteApi['setRoute']>().mockResolvedValue(actionOk(withRoute(null)))
    renderRoute({ device: withRoute(sweden), setRoute })
    expect(screen.getByRole('radio', { name: /Through an egress gateway/ })).toBeChecked()

    fireEvent.click(screen.getByRole('radio', { name: /Direct/ }))
    save()

    await waitFor(() => expect(setRoute).toHaveBeenCalledExactlyOnceWith(applicationPreview.id, null))
  })

  it('keeps the chosen gateway when the change is refused', async () => {
    const setRoute = vi
      .fn<EgressRouteApi['setRoute']>()
      .mockResolvedValue(
        actionError({ message: 'This egress gateway no longer exists. Choose another one.', code: 'validation' })
      )
    const { onUpdated } = renderRoute({ setRoute })

    await chooseGateway('Sweden VPN')
    save()

    await waitFor(() =>
      expect(toast).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ title: 'Could not change the internet route', variant: 'danger' })
      )
    )
    expect(onUpdated).not.toHaveBeenCalled()
    expect(screen.getByRole('radio', { name: /Through an egress gateway/ })).toBeChecked()
  })

  it('points out that approved local destinations never use the gateway', async () => {
    renderRoute()
    expect(routeSection()).not.toHaveTextContent('The gateway carries no traffic')

    await chooseGateway('Sweden VPN')
    expect(routeSection()).toHaveTextContent('The gateway carries no traffic')

    fireEvent.click(screen.getByRole('radio', { name: /Internet only/ }))
    expect(routeSection()).not.toHaveTextContent('The gateway carries no traffic')
  })

  it('warns that a device whose gateway is down has no internet', () => {
    renderRoute({ device: withRoute({ ...sweden, state: 'tunnel-down' }), editable: false })

    expect(screen.getByText('No internet through Sweden VPN')).toBeVisible()
    expect(screen.getByText(/its tunnel is down/)).toBeVisible()
    expect(screen.getByText(/A platform administrator can check the gateway under Networking/)).toBeVisible()
  })

  it('tells someone who can change the route how to get internet back now', () => {
    renderRoute({ device: withRoute({ ...sweden, state: 'tunnel-down' }) })

    expect(screen.getByText(/set the internet route to Direct and save/)).toBeVisible()
  })

  it('shows the chosen gateway with its state and the one it replaces', async () => {
    renderRoute({ device: withRoute(sweden) })
    expect(await within(routeSection()).findByText('Sweden VPN')).toBeVisible()
    expect(routeSection()).toHaveTextContent('Connected')

    await chooseGateway('Netherlands')
    expect(routeSection()).toHaveTextContent('Tunnel down')
    expect(routeSection()).toHaveTextContent('was Sweden VPN')
  })

  it('sends an administrator to add a gateway when there is none', async () => {
    renderRoute({ canManageGateways: true, listOptions: () => Promise.resolve(actionOk([])) })
    fireEvent.click(screen.getByRole('radio', { name: /Through an egress gateway/ }))

    expect(await within(routeSection()).findByText('No egress gateways yet')).toBeVisible()
    expect(within(routeSection()).getByRole('link', { name: 'Add gateway' })).toHaveAttribute(
      'href',
      '/admin/networking/egress-gateways'
    )
  })

  it('tells someone who cannot add gateways who can', async () => {
    renderRoute({ listOptions: () => Promise.resolve(actionOk([])) })
    fireEvent.click(screen.getByRole('radio', { name: /Through an egress gateway/ }))

    expect(await within(routeSection()).findByText(/A platform administrator can add one/)).toBeVisible()
    expect(within(routeSection()).queryByRole('link', { name: 'Add gateway' })).toBeNull()
  })

  it('offers a retry when the gateways cannot be read', async () => {
    const listOptions = vi
      .fn<EgressRouteApi['listOptions']>()
      .mockResolvedValueOnce(actionError({ message: 'The orchestrator is unavailable.' }))
      .mockResolvedValue(actionOk([...options]))
    renderRoute({ listOptions })
    fireEvent.click(screen.getByRole('radio', { name: /Through an egress gateway/ }))

    expect(await within(routeSection()).findByText('Could not load egress gateways')).toBeVisible()
    fireEvent.click(within(routeSection()).getByRole('button', { name: 'Retry' }))
    expect(await within(routeSection()).findByRole('button', { name: /^(Change|Choose) gateway$/ })).toBeVisible()
  })

  it('tells someone without permission why the route cannot be changed', () => {
    renderRoute({ device: withRoute(sweden), editable: false })

    expect(routeSection()).toHaveTextContent('Sweden VPN · Connected')
    expect(routeSection()).toHaveTextContent('You need permission to use egress gateways')
    expect(within(routeSection()).queryByRole('radio')).toBeNull()
  })
})
