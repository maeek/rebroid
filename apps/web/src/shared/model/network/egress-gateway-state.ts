import type { BadgeTone } from '@/components/ui/badge'
import type { EgressGatewayState } from '@/shared/contracts/egress-gateways'

type EgressGatewayStatePresentation = {
  label: string
  tone: BadgeTone
  /** Whether devices on the gateway reach the internet right now. */
  routesTraffic: boolean
  description: string
}

const presentations: Record<EgressGatewayState, EgressGatewayStatePresentation> = {
  connected: {
    label: 'Connected',
    tone: 'success',
    routesTraffic: true,
    description: 'The VPN container is running and devices on this gateway reach the internet through it.'
  },
  reconnecting: {
    label: 'Reconnecting',
    tone: 'info',
    routesTraffic: false,
    description:
      'Rebroid is connecting to the VPN container. Devices on this gateway have no internet until it connects.'
  },
  'container-stopped': {
    label: 'Container stopped',
    tone: 'warning',
    routesTraffic: false,
    description: 'The VPN container is not running. Devices on this gateway have no internet until it runs.'
  },
  'tunnel-down': {
    label: 'Tunnel down',
    tone: 'danger',
    routesTraffic: false,
    description:
      'The VPN container is running but its tunnel is down. Devices on this gateway have no internet until it is back.'
  },
  'setup-required': {
    label: 'Setup required',
    tone: 'warning',
    routesTraffic: false,
    description:
      'Rebroid cannot attach the VPN container until you change the container. Devices on this gateway have no internet until then.'
  },
  failed: {
    label: 'Failing',
    tone: 'danger',
    routesTraffic: false,
    description:
      'Rebroid could not set up the gateway and keeps retrying. Devices on this gateway have no internet until it connects.'
  }
}

/**
 * How the console names a gateway state; shared by the gateway list and the device route views.
 * `label` and `description` are English: show them through `useEgressRouteLabels()` (`@/shared/ui/network`).
 */
export const egressGatewayStatePresentation = (state: EgressGatewayState) => presentations[state]
