import { actionOk } from '@/shared/actions/action-result'
import { applicationPreview } from '@/shared/testing/application-preview'
import type { EgressRouteApi } from './egress-route-api'
import type { AndroidApplication, AndroidEgressRoute } from '@/shared/contracts/application'
import type { EgressGateway, EgressGatewayOption } from '@/shared/contracts/egress-gateways'

const previewEgressGateways: EgressGatewayOption[] = [
  { id: 'gw-se', name: 'Sweden VPN', state: 'connected' },
  { id: 'gw-nl', name: 'Netherlands', state: 'tunnel-down' }
]

export const previewEgressRoute = (state: AndroidEgressRoute['state'] = 'connected'): AndroidEgressRoute => ({
  gatewayId: 'gw-se',
  gatewayName: 'Sweden VPN',
  state
})

/**
 * Answers like the server without a session. `device` is the stored device a route change returns, so the
 * preview keeps its other settings.
 */
export const egressRoutePreviewApi = (device: () => AndroidApplication = () => applicationPreview): EgressRouteApi => ({
  listOptions: () => Promise.resolve(actionOk(previewEgressGateways)),
  setRoute: (_deviceId, gatewayId) => {
    const gateway = previewEgressGateways.find(option => option.id === gatewayId)
    const egressRoute = gateway ? { gatewayId: gateway.id, gatewayName: gateway.name, state: gateway.state } : null
    return Promise.resolve(actionOk({ ...device(), egressRoute }))
  },
  addGateway: {
    candidates: () =>
      Promise.resolve(
        actionOk({
          containers: [{ id: 'c0ffee5', name: 'gluetun-de', image: 'qmcgaw/gluetun:latest', state: 'running' }]
        })
      ),
    create: input => Promise.resolve(actionOk(previewAddedGateway(input.name, input.containerName)))
  }
})

const previewAddedGateway = (name: string, containerName: string): EgressGateway => ({
  id: 'gw-preview-added',
  name,
  sourceType: 'container',
  containerName,
  containerId: 'c0ffee5',
  composeService: null,
  composeNetworks: [],
  keepAttached: false,
  state: 'reconnecting',
  stateReason: null,
  problem: null,
  egressNetworkName: 'rebroid-egress-preview',
  gatewayIp: null,
  lastExitIp: null,
  lastExitCountry: null,
  lastTestedAt: null,
  deviceCount: 0,
  createdAt: '2026-12-13T09:00:00.000Z',
  updatedAt: '2026-12-13T09:00:00.000Z'
})
