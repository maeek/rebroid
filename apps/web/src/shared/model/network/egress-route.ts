import { LOCAL_NETWORK_CIDRS, normalizeIpv4Cidr } from '@rebroid/core/firewall/policy'
import { egressGatewayStatePresentation } from './egress-gateway-state'
import type { AndroidEgressRoute } from '@/shared/contracts/application'
import type { EgressGatewayState } from '@/shared/contracts/egress-gateways'

/** @deprecated English only. Use `useEgressRouteLabels().direct` from `@/shared/ui/network/use-egress-route-labels`. */
export const directRouteLabel = 'Direct'

/**
 * "Sweden VPN · Connected", or "Direct" for a device that uses the server's own connection.
 * @deprecated English only. Use `useEgressRouteLabels().routeSummary`.
 */
export const egressRouteSummary = (route: AndroidEgressRoute | null) =>
  route ? egressGatewayOptionLabel({ name: route.gatewayName, state: route.state }) : directRouteLabel

/**
 * A gateway in a picker or a summary: its name and state.
 * @deprecated English only. Use `useEgressRouteLabels().option`.
 */
export const egressGatewayOptionLabel = ({ name, state }: { name: string; state: EgressGatewayState }) =>
  `${name} · ${egressGatewayStatePresentation(state).label}`

/** Whether a routed device has no internet right now because its gateway carries no traffic. */
export const egressRouteDown = (route: AndroidEgressRoute | null) =>
  route !== null && !egressGatewayStatePresentation(route.state).routesTraffic

const ipv4Bounds = (cidr: string) => {
  const normalized = normalizeIpv4Cidr(cidr)
  if (!normalized) return null
  const [address, prefix] = normalized.split('/')
  const value = address.split('.').reduce((total, octet) => total * 256 + Number(octet), 0)
  const size = 2 ** (32 - Number(prefix))
  const start = Math.floor(value / size) * size
  return { start, end: start + size - 1 }
}

const localRanges = LOCAL_NETWORK_CIDRS.map(cidr => ipv4Bounds(cidr)!)

/**
 * Whether every destination lies in a local or private range. Such a device sends nothing to the internet, so
 * routing it through a gateway changes nothing.
 */
export const reachesOnlyLocalAddresses = (cidrs: string[]) =>
  cidrs.every(cidr => {
    const bounds = ipv4Bounds(cidr)
    return bounds !== null && localRanges.some(range => bounds.start >= range.start && bounds.end <= range.end)
  })
