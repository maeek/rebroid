import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { containerResourceHref, networkHref } from '@/shared/model/container-resource-href'
import { outboundAccessLabel, outboundEnforcement } from '@/shared/model/network/outbound-policy'
import { isContainerRunning } from '@/shared/model/platform/container-state'
import { readNetworkInspect } from '@/shared/model/platform/docker-inspect'
import type { FirewallPolicyApplication } from '@/shared/contracts/application'
import type {
  DockerResourceRef,
  PlatformContainer,
  PlatformNetwork,
  PlatformNetworkDetails
} from '@/shared/contracts/platform'
import type { Route } from 'next'
import type { useTranslations } from 'next-intl'

/**
 * The network neighbourhood of one container or one network, laid out in columns from the resource on the left to
 * the way out of the host on the right. Only the resource's own connections are drawn, never the wider topology.
 */

/** Translates the drawing's captions; `platformDetails.topology`. */
type TopologyTranslator = ReturnType<typeof useTranslations<'platformDetails.topology'>>

type TopologySide = 'left' | 'right' | 'top' | 'bottom'

export type TopologyMember = { key: string; name: string; address: string | null; href: Route }

/** The device's saved outbound policy and whether the firewall enforces it, as its network settings word them. */
export type TopologyPolicy = {
  access: string
  href: Route
  enforcement: string
  tone: 'success' | 'neutral' | 'warning' | 'danger'
  description: string
}

export type TopologyNodeData =
  | {
      kind: 'container'
      title: string
      detail: string | null
      href: Route | null
      focused: boolean
      running: boolean
    }
  | { kind: 'network'; title: string; detail: string; href: Route | null; focused: boolean }
  | { kind: 'gateway'; address: string }
  | { kind: 'outbound'; title: string; detail: string; blocked: boolean; policy: TopologyPolicy | null }
  | { kind: 'host'; bindings: string[] }
  | { kind: 'members'; title: string; members: TopologyMember[]; hiddenCount: number; href: Route | null }

type TopologyNode = { id: string; x: number; y: number; width: number; height: number; data: TopologyNodeData }

type TopologyEdge = {
  id: string
  source: string
  target: string
  sourceSide: TopologySide
  targetSide: TopologySide
  label: string | null
  /** Focus edges trace the resource's own path out of the host; muted ones show shared membership. */
  tone: 'focus' | 'muted'
  dashed: boolean
  arrow: boolean
}

export type Topology = { nodes: TopologyNode[]; edges: TopologyEdge[]; width: number; height: number }

type TopologyNetwork = Pick<PlatformNetwork, 'id' | 'name' | 'driver' | 'internal' | 'subnets' | 'gateways'>

type ContainerPort = PlatformContainer['ports'][number]

export type ContainerTopologyInput = {
  t: TopologyTranslator
  /** The Docker host of the container and of everything drawn around it. */
  hostId: string
  container: Pick<PlatformContainer, 'id' | 'names' | 'shortId' | 'state' | 'ports' | 'applicationName'>
  endpoints: { network: string; ipAddress: string | null; gateway: string | null }[]
  /** Networks the container is attached to, matched to its endpoints by name. */
  networks: TopologyNetwork[]
  /** The other containers on a network, by network ID. A network without an entry shows no member list. */
  members: Record<string, TopologyMember[]>
  /** The outbound policy of the device the container runs, when the firewall enforces device policies. */
  egress?: FirewallPolicyApplication | null
}

export type NetworkTopologyInput = {
  t: TopologyTranslator
  /** The Docker host of the network and of everything drawn around it. */
  hostId: string
  network: TopologyNetwork
  containers: (Pick<PlatformContainer, 'id' | 'names' | 'shortId' | 'state' | 'applicationName'> & {
    address: string | null
  })[]
  /** The outbound policy of the device the network belongs to, when the firewall enforces device policies. */
  egress?: FirewallPolicyApplication | null
}

const size = {
  container: { width: 240, height: 72 },
  network: { width: 240, height: 72 },
  gateway: { width: 176, height: 64 },
  outbound: { width: 248, height: 72 },
  outboundWithPolicy: { width: 248, height: 108 },
  host: { width: 208 },
  memberRow: 24,
  membersChrome: 44,
  hostRow: 20,
  hostChrome: 44
} as const

const columnGap = 88
/** Wider, to fit the address written on the container's edges. */
const labelledColumnGap = 136
const rowGap = 40
const membersGap = 28
const membersShown = 4
const networkContainersShown = 8
const networkContainerGap = 16

const containerDisplayName = (container: Pick<PlatformContainer, 'names' | 'shortId'>) =>
  container.names[0]?.replace(/^\//, '') || container.shortId

const withoutPrefix = (address: string | null) => address?.split('/')[0] ?? null

export const noNetworking = (network: Pick<TopologyNetwork, 'driver'>) =>
  network.driver === 'null' || network.driver === 'none'

const networkDetail = (t: TopologyTranslator, network: TopologyNetwork) => {
  if (network.driver === 'host') return t('network.hostDriver')
  if (noNetworking(network)) return t('network.noneDriver')
  return [network.driver, ...network.subnets].join(' · ')
}

type ExitRoute =
  { kind: 'blocked'; title: string; detail: string } | { kind: 'outbound'; gateway: string | null; via: string }

/** How traffic from a network leaves the host, from Docker's own settings only. */
const exitRoute = (t: TopologyTranslator, network: TopologyNetwork, gateway: string | null): ExitRoute => {
  if (noNetworking(network)) return { kind: 'blocked', title: t('outbound.none'), detail: t('outbound.noInterface') }
  if (network.internal) return { kind: 'blocked', title: t('outbound.none'), detail: t('outbound.internal') }
  if (network.driver === 'host') return { kind: 'outbound', gateway: null, via: 'host' }
  return { kind: 'outbound', gateway, via: network.driver === 'bridge' ? 'host' : network.driver }
}

const topologyPolicy = (t: TopologyTranslator, device: FirewallPolicyApplication): TopologyPolicy => {
  const { policy } = device.network
  const enforcement = outboundEnforcement(device.status.currentStatus, policy)
  return {
    access: outboundAccessLabel(policy),
    href: appResourceHref(device.id, 'network'),
    enforcement: policy.enabled
      ? `${enforcement.label} · ${t('outbound.allowed', { count: policy.allowCidrs.length })}`
      : enforcement.label,
    tone: enforcement.tone,
    description: enforcement.description
  }
}

const outboundDetail = (t: TopologyTranslator, vias: Set<string>) =>
  t('outbound.through', {
    route: [...vias]
      .map(via => (via === 'host' ? t('outbound.viaHost') : t('outbound.viaDriver', { driver: via })))
      .join(t('outbound.or'))
  })

const edge = (
  source: string,
  target: string,
  options: Partial<Omit<TopologyEdge, 'id' | 'source' | 'target'>> = {}
): TopologyEdge => ({
  id: `${source}->${target}`,
  source,
  target,
  sourceSide: 'right',
  targetSide: 'left',
  label: null,
  tone: 'focus',
  dashed: false,
  arrow: true,
  ...options
})

const centreY = (node: TopologyNode) => node.y + node.height / 2

const placeCentred = (node: Omit<TopologyNode, 'y'>, centre: number): TopologyNode => ({
  ...node,
  y: Math.round(centre - node.height / 2)
})

/** Moves every node so the drawing starts at the origin, and measures it. */
const normalise = (nodes: TopologyNode[], edges: TopologyEdge[]): Topology => {
  if (nodes.length === 0) return { nodes, edges, width: 0, height: 0 }
  const left = Math.min(...nodes.map(node => node.x))
  const top = Math.min(...nodes.map(node => node.y))
  const moved = nodes.map(node => ({ ...node, x: node.x - left, y: node.y - top }))
  return {
    nodes: moved,
    edges,
    width: Math.max(...moved.map(node => node.x + node.width)),
    height: Math.max(...moved.map(node => node.y + node.height))
  }
}

type NetworkRoute = {
  network: TopologyNetwork
  gateway: string | null
  members: TopologyMember[] | null
  focused: boolean
}

const membersNode = (
  t: TopologyTranslator,
  hostId: string,
  network: TopologyNetwork,
  members: TopologyMember[],
  x: number,
  y: number
): TopologyNode => {
  const shown = members.slice(0, membersShown)
  const hiddenCount = members.length - shown.length
  return {
    id: `members:${network.id}`,
    x,
    y,
    width: size.network.width,
    height: size.membersChrome + size.memberRow * (shown.length + (hiddenCount ? 1 : 0)),
    data: {
      kind: 'members',
      title: t('members.title'),
      members: shown,
      hiddenCount,
      href: hiddenCount ? networkHref({ hostId, id: network.id }) : null
    }
  }
}

/**
 * Lays out each network as one route: network, then gateway, then the shared way out. Routes stack downward, each
 * with the network's other members listed under it. Returns the centre of each network for the caller's nodes.
 */
const layoutRoutes = (
  t: TopologyTranslator,
  hostId: string,
  routes: NetworkRoute[],
  networkX: number,
  policy: TopologyPolicy | null
) => {
  const gatewayX = networkX + size.network.width + columnGap
  const exits = routes.map(({ network, gateway }) => exitRoute(t, network, gateway))
  // Without anything between a network and the way out, the two stand side by side.
  const isDirect = exits.every(exit => exit.kind === 'outbound' && !exit.gateway)
  const outboundX = isDirect ? gatewayX : gatewayX + size.gateway.width + columnGap
  const nodes: TopologyNode[] = []
  const edges: TopologyEdge[] = []
  const networkCentres: number[] = []
  const outboundSources: { id: string; centre: number }[] = []
  const vias = new Set<string>()
  let top = 0

  for (const [index, { network, members, focused }] of routes.entries()) {
    const networkId = `network:${network.id}`
    const networkNode: TopologyNode = {
      id: networkId,
      x: networkX,
      y: top,
      ...size.network,
      data: {
        kind: 'network',
        title: network.name,
        detail: networkDetail(t, network),
        href: focused ? null : networkHref({ hostId, id: network.id }),
        focused
      }
    }
    nodes.push(networkNode)
    const centre = centreY(networkNode)
    networkCentres.push(centre)

    const route = exits[index]
    if (route.kind === 'blocked') {
      const blockedId = `blocked:${network.id}`
      nodes.push(
        placeCentred(
          {
            id: blockedId,
            x: gatewayX,
            ...size.outbound,
            data: { kind: 'outbound', title: route.title, detail: route.detail, blocked: true, policy: null }
          },
          centre
        )
      )
      edges.push(edge(networkId, blockedId, { tone: 'muted', dashed: true, arrow: false }))
    } else if (route.gateway) {
      const gatewayId = `gateway:${network.id}`
      nodes.push(
        placeCentred(
          { id: gatewayId, x: gatewayX, ...size.gateway, data: { kind: 'gateway', address: route.gateway } },
          centre
        )
      )
      edges.push(edge(networkId, gatewayId))
      outboundSources.push({ id: gatewayId, centre })
      vias.add(route.via)
    } else {
      outboundSources.push({ id: networkId, centre })
      vias.add(route.via)
    }

    let rowHeight = size.network.height
    if (members?.length) {
      const node = membersNode(t, hostId, network, members, networkX, top + size.network.height + membersGap)
      nodes.push(node)
      edges.push(
        edge(networkId, node.id, { sourceSide: 'bottom', targetSide: 'top', tone: 'muted', dashed: true, arrow: false })
      )
      rowHeight += membersGap + node.height
    }
    top += rowHeight + rowGap
  }

  if (outboundSources.length) {
    const centre = (outboundSources[0].centre + outboundSources[outboundSources.length - 1].centre) / 2
    nodes.push(
      placeCentred(
        {
          id: 'outbound',
          x: outboundX,
          ...(policy ? size.outboundWithPolicy : size.outbound),
          data: {
            kind: 'outbound',
            title: t('outbound.title'),
            detail: outboundDetail(t, vias),
            blocked: false,
            policy
          }
        },
        centre
      )
    )
    for (const source of outboundSources) edges.push(edge(source.id, 'outbound'))
  }

  return { nodes, edges, networkCentres }
}

const publishedBindings = (ports: ContainerPort[]) =>
  ports
    .filter(port => port.publicPort)
    .map(port => `${port.ip ?? '*'}:${port.publicPort} → ${port.privatePort}/${port.type}`)

/** The container, each network it is attached to and the way out of the host, or null without networks. */
export const buildContainerTopology = ({
  t,
  hostId,
  container,
  endpoints,
  networks,
  members,
  egress
}: ContainerTopologyInput): Topology | null => {
  if (endpoints.length === 0) return null
  const routes = endpoints.map(endpoint => {
    const network = networks.find(item => item.name === endpoint.network) ?? {
      id: endpoint.network,
      name: endpoint.network,
      driver: 'bridge',
      internal: false,
      subnets: [],
      gateways: []
    }
    return {
      endpoint,
      network,
      gateway: endpoint.gateway ?? network.gateways[0] ?? null,
      members: members[network.id] ?? null,
      focused: false
    }
  })

  const bindings = publishedBindings(container.ports)
  const containerX = bindings.length ? size.host.width + columnGap : 0
  const { nodes, edges, networkCentres } = layoutRoutes(
    t,
    hostId,
    routes,
    containerX + size.container.width + labelledColumnGap,
    egress ? topologyPolicy(t, egress) : null
  )
  const centre = (networkCentres[0] + networkCentres[networkCentres.length - 1]) / 2

  const leading: TopologyNode[] = []
  const leadingEdges: TopologyEdge[] = []
  if (bindings.length) {
    leading.push(
      placeCentred(
        {
          id: 'host',
          x: 0,
          width: size.host.width,
          height: size.hostChrome + size.hostRow * bindings.length,
          data: { kind: 'host', bindings }
        },
        centre
      )
    )
    leadingEdges.push(edge('host', 'container', { tone: 'muted' }))
  }
  leading.push(
    placeCentred(
      {
        id: 'container',
        x: containerX,
        ...size.container,
        data: {
          kind: 'container',
          title: container.applicationName ?? containerDisplayName(container),
          detail: container.applicationName ? containerDisplayName(container) : container.shortId,
          href: null,
          focused: true,
          running: isContainerRunning(container)
        }
      },
      centre
    )
  )
  for (const { endpoint, network } of routes) {
    // A stopped container has no address yet, and its line says so without words over it.
    const waiting = !endpoint.ipAddress && !isContainerRunning(container)
    leadingEdges.push(
      edge(
        'container',
        `network:${network.id}`,
        waiting ? { tone: 'muted', dashed: true, arrow: false } : { label: endpoint.ipAddress ?? t('address.none') }
      )
    )
  }

  return normalise([...leading, ...nodes], [...leadingEdges, ...edges])
}

/** The network, the containers attached to it and the way out of the host. */
export const buildNetworkTopology = ({ t, hostId, network, containers, egress }: NetworkTopologyInput): Topology => {
  const shown = containers.slice(0, networkContainersShown)
  const hiddenCount = containers.length - shown.length
  const networkX = containers.length ? size.container.width + columnGap + 32 : 0
  const { nodes, edges, networkCentres } = layoutRoutes(
    t,
    hostId,
    [{ network, gateway: network.gateways[0] ?? null, members: null, focused: true }],
    networkX,
    egress ? topologyPolicy(t, egress) : null
  )
  const networkId = `network:${network.id}`
  const step = size.container.height + networkContainerGap

  const column: TopologyNode[] = shown.map((container, index) => ({
    id: `container:${container.id}`,
    x: 0,
    y: index * step,
    ...size.container,
    data: {
      kind: 'container',
      title: container.applicationName ?? containerDisplayName(container),
      detail: withoutPrefix(container.address) ?? container.shortId,
      href: containerResourceHref({ hostId, id: container.id }),
      focused: false,
      running: isContainerRunning(container)
    }
  }))
  if (hiddenCount) {
    column.push({
      id: 'containers:more',
      x: 0,
      y: shown.length * step,
      width: size.container.width,
      height: size.membersChrome,
      data: {
        kind: 'members',
        title: t('members.moreAttached', { count: hiddenCount }),
        members: [],
        hiddenCount,
        href: null
      }
    })
  }

  // Centre the column of containers on the network, which stays where its route put it.
  const columnHeight = column.length ? column[column.length - 1].y + column[column.length - 1].height : 0
  const offset = Math.round(networkCentres[0] - columnHeight / 2)
  const placed = column.map(node => ({ ...node, y: node.y + offset }))
  const containerEdges = placed
    .filter(node => node.data.kind === 'container')
    .map(node => edge(node.id, networkId, { tone: 'muted', arrow: false }))

  return normalise([...placed, ...nodes], [...containerEdges, ...edges])
}

/** The other containers on each of a container's networks, from the networks' own details. */
export const networkMembers = (
  { hostId, id: containerId }: DockerResourceRef,
  networks: Pick<PlatformNetworkDetails, 'network' | 'relatedContainers' | 'inspect'>[]
): Record<string, TopologyMember[]> =>
  Object.fromEntries(
    networks.map(details => {
      const addresses = new Map(
        readNetworkInspect(details.inspect).endpoints.map(endpoint => [endpoint.id, endpoint.ipv4Address])
      )
      return [
        details.network.id,
        details.relatedContainers
          .filter(container => container.id !== containerId)
          .map(container => ({
            key: container.id,
            name: container.applicationName ?? containerDisplayName(container),
            address: withoutPrefix(addresses.get(container.id) ?? null),
            href: containerResourceHref({ hostId, id: container.id })
          }))
      ]
    })
  )

export const topologyZoom = { min: 0.5, max: 1 } as const

/**
 * The pan and zoom that show a drawing in a frame. It shrinks to fit down to the smallest readable zoom; a drawing
 * still too wide, as on a phone, starts from the left, where the resource is, and the rest is a pan away.
 */
export const fitTopology = (topology: Pick<Topology, 'width' | 'height'>, width: number, height: number) => {
  const padding = 24
  const fit = Math.min(
    (width - padding * 2) / Math.max(topology.width, 1),
    (height - padding * 2) / Math.max(topology.height, 1)
  )
  const zoom = Math.min(Math.max(fit, topologyZoom.min), topologyZoom.max)
  const drawnWidth = topology.width * zoom
  return {
    x: Math.round(drawnWidth + padding * 2 > width ? padding : (width - drawnWidth) / 2),
    y: Math.round((height - topology.height * zoom) / 2),
    zoom
  }
}
