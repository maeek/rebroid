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
      'Rebroid cannot attach the VPN container until you change it. Devices on this gateway have no internet until then.'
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

let regionNames: Intl.DisplayNames | undefined

/** The English name of the country an exit IP check reported, or the reported value when it is not a region code. */
export const exitCountryName = (country: string | null) => {
  const value = country?.trim()
  if (!value) return null
  if (!/^[A-Za-z]{2}$/.test(value)) return value
  regionNames ??= new Intl.DisplayNames(['en'], { type: 'region', fallback: 'code' })
  return regionNames.of(value.toUpperCase()) ?? value
}

/** The exit IP with its country, such as "185.65.134.1 · Sweden", or null before the first check. */
export const exitLocationLabel = (exitIp: string | null, country: string | null) => {
  if (!exitIp) return null
  const name = exitCountryName(country)
  return name ? `${exitIp} · ${name}` : exitIp
}
