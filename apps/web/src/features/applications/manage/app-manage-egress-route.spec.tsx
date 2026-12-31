import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EgressRouteApiProvider,
  type EgressRouteApi
} from '@/features/applications/components/egress-route/egress-route-api'
import { mapAndroidApplicationToAppDefinition } from '@/features/applications/domain/app-mapper'
import { actionOk } from '@/shared/actions/action-result'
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

describe('Internet route on the Network tab', () => {
  beforeEach(() => vi.resetAllMocks())

  it('sends an administrator to add a gateway when there is none', async () => {
    renderRoute({ canManageGateways: true, listOptions: () => Promise.resolve(actionOk([])) })
    fireEvent.click(screen.getByRole('radio', { name: /Through an egress gateway/ }))

    expect(await within(routeSection()).findByText('No egress gateways yet')).toBeVisible()
    expect(within(routeSection()).getByRole('link', { name: 'Add gateway' })).toHaveAttribute(
      'href',
      '/admin/networking/egress-gateways'
    )
  })

  it('tells someone without permission why the route cannot be changed', () => {
    renderRoute({ device: withRoute(sweden), editable: false })

    expect(routeSection()).toHaveTextContent('Sweden VPN · Connected')
    expect(routeSection()).toHaveTextContent('You need permission to use egress gateways')
    expect(within(routeSection()).queryByRole('radio')).toBeNull()
  })
})
