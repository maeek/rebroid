import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import {
  buildContainerTopology,
  buildNetworkTopology,
  fitTopology,
  networkMembers,
  type ContainerTopologyInput,
  type Topology
} from './network-topology-model'

const t = createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: 'platformDetails.topology' })

const network = {
  id: 'net-1',
  name: 'rebroid-net-1',
  driver: 'bridge',
  internal: false,
  subnets: ['172.22.0.0/16'],
  gateways: ['172.22.0.1']
}

const container = {
  id: 'container-1',
  names: ['rebroid-1'],
  shortId: 'container-1',
  state: 'running',
  ports: [{ privatePort: 5555, type: 'tcp' }],
  applicationName: 'Shop'
} as ContainerTopologyInput['container']

const containerInput = (overrides: Partial<ContainerTopologyInput> = {}): ContainerTopologyInput => ({
  t,
  hostId: 'local',
  container,
  endpoints: [{ network: 'rebroid-net-1', ipAddress: '172.22.0.3/16', gateway: '172.22.0.1' }],
  networks: [network],
  members: {},
  ...overrides
})

const node = (topology: Topology, id: string) => {
  const found = topology.nodes.find(item => item.id === id)
  if (!found) throw new Error(`No node ${id}`)
  return found
}
const centre = (topology: Topology, id: string) => node(topology, id).y + node(topology, id).height / 2
const links = (topology: Topology) => topology.edges.map(edge => `${edge.source}->${edge.target}`)

describe('container network topology', () => {
  it('traces the container through its network and gateway out of the host', () => {
    const topology = buildContainerTopology(containerInput())
    if (!topology) throw new Error('Expected a topology')

    expect(links(topology)).toEqual([
      'container->network:net-1',
      'network:net-1->gateway:net-1',
      'gateway:net-1->outbound'
    ])
    expect(topology.edges[0]).toMatchObject({ label: '172.22.0.3/16', tone: 'focus', arrow: true })
    expect(node(topology, 'container').data).toMatchObject({ title: 'Shop', detail: 'rebroid-1', focused: true })
    expect(node(topology, 'network:net-1').data).toMatchObject({
      detail: 'bridge · 172.22.0.0/16',
      href: '/admin/docker/networks/local/net-1'
    })
    expect(node(topology, 'outbound').data).toMatchObject({ detail: 'Through the host', blocked: false })
    for (const id of ['network:net-1', 'gateway:net-1', 'outbound']) expect(centre(topology, id)).toBe(36)
    expect(Math.min(...topology.nodes.map(item => item.y))).toBe(0)
    expect(topology.width).toBe(node(topology, 'outbound').x + node(topology, 'outbound').width)
  })

  it('lists other members under their network and links to the rest', () => {
    const members = Array.from({ length: 6 }, (_, index) => ({
      key: `peer-${index}`,
      name: `peer-${index}`,
      address: `172.22.0.${index + 10}`,
      href: containerResourceHref({ hostId: 'local', id: `peer-${index}` })
    }))
    const topology = buildContainerTopology(containerInput({ members: { 'net-1': members } }))
    if (!topology) throw new Error('Expected a topology')

    const list = node(topology, 'members:net-1')
    expect(list.data).toMatchObject({ hiddenCount: 2, href: '/admin/docker/networks/local/net-1' })
    expect(list.data.kind === 'members' && list.data.members.map(member => member.key)).toEqual([
      'peer-0',
      'peer-1',
      'peer-2',
      'peer-3'
    ])
    expect(list.y).toBeGreaterThan(node(topology, 'network:net-1').y + node(topology, 'network:net-1').height)
    expect(topology.edges.find(edge => edge.target === 'members:net-1')).toMatchObject({
      sourceSide: 'bottom',
      targetSide: 'top',
      tone: 'muted',
      dashed: true
    })
  })

  it('shows published ports as a host entry before the container', () => {
    const topology = buildContainerTopology(
      containerInput({
        container: { ...container, ports: [{ ip: '0.0.0.0', publicPort: 8080, privatePort: 80, type: 'tcp' }] }
      })
    )
    if (!topology) throw new Error('Expected a topology')

    expect(node(topology, 'host').data).toEqual({ kind: 'host', bindings: ['0.0.0.0:8080 → 80/tcp'] })
    expect(node(topology, 'host').x).toBeLessThan(node(topology, 'container').x)
    expect(links(topology)[0]).toBe('host->container')
  })

  it('ends an internal network without a way out and centres the container between its networks', () => {
    const internal = { ...network, id: 'net-2', name: 'private', internal: true, gateways: [] }
    const topology = buildContainerTopology(
      containerInput({
        endpoints: [
          { network: 'rebroid-net-1', ipAddress: '172.22.0.3/16', gateway: '172.22.0.1' },
          { network: 'private', ipAddress: '10.0.0.2/24', gateway: null }
        ],
        networks: [network, internal]
      })
    )
    if (!topology) throw new Error('Expected a topology')

    expect(node(topology, 'blocked:net-2').data).toMatchObject({ detail: 'Internal network', blocked: true })
    expect(links(topology)).not.toContain('network:net-2->outbound')
    expect(centre(topology, 'container')).toBe(
      (centre(topology, 'network:net-1') + centre(topology, 'network:net-2')) / 2
    )
    expect(centre(topology, 'outbound')).toBe(centre(topology, 'gateway:net-1'))
  })

  it('draws a dashed line without words to the network of a stopped container', () => {
    const topology = buildContainerTopology(
      containerInput({
        container: { ...container, state: 'exited' },
        endpoints: [{ network: 'rebroid-net-1', ipAddress: null, gateway: null }]
      })
    )

    expect(topology?.edges[0]).toMatchObject({ label: null, tone: 'muted', dashed: true, arrow: false })
    expect(topology && links(topology)).toContain('network:net-1->gateway:net-1')
  })

  it('puts the way out beside a network without a gateway', () => {
    const direct = buildContainerTopology(
      containerInput({
        endpoints: [{ network: 'rebroid-net-1', ipAddress: '172.22.0.3/16', gateway: null }],
        networks: [{ ...network, gateways: [] }]
      })
    )
    const routed = buildContainerTopology(containerInput())
    if (!direct || !routed) throw new Error('Expected a topology')

    expect(links(direct)).toContain('network:net-1->outbound')
    expect(node(direct, 'outbound').x).toBe(node(routed, 'gateway:net-1').x)
  })

  it("shows the device's outbound policy and whether it is enforced", () => {
    const device = {
      id: 'app-1',
      name: 'Shop',
      ownerUserId: null,
      status: { currentStatus: 'running' as const },
      network: {
        policy: {
          enabled: true,
          allowCidrs: ['10.0.0.0/8', '1.1.1.1/32'],
          allowInternet: false,
          result: { status: 'applied' as const, code: 'applied' as const, message: 'Applied', hint: null },
          appliedAt: null
        }
      }
    }
    const topology = buildContainerTopology(containerInput({ egress: device }))
    if (!topology) throw new Error('Expected a topology')

    expect(node(topology, 'outbound').data).toMatchObject({
      policy: {
        access: 'Approved destinations only',
        href: '/machines/android/app-1/network',
        enforcement: 'Enforced · 2 allowed',
        tone: 'success'
      }
    })
    expect(centre(topology, 'outbound')).toBe(centre(topology, 'gateway:net-1'))

    const stopped = buildContainerTopology(
      containerInput({
        egress: {
          ...device,
          status: { currentStatus: 'stopped' },
          network: { policy: { ...device.network.policy, enabled: false, allowCidrs: [] } }
        }
      })
    )
    expect(stopped && node(stopped, 'outbound').data).toMatchObject({
      policy: { access: 'Unrestricted', enforcement: 'No app restriction', tone: 'neutral' }
    })
    expect(buildContainerTopology(containerInput())?.nodes.find(item => item.id === 'outbound')?.data).toMatchObject({
      policy: null
    })
  })

  it('draws nothing for a container without networks', () => {
    expect(buildContainerTopology(containerInput({ endpoints: [] }))).toBeNull()
  })
})

describe('network topology', () => {
  const attached = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      id: `container-${index}`,
      names: [`/runtime-${index}`],
      shortId: `short-${index}`,
      state: 'running',
      applicationName: null,
      address: `172.22.0.${index + 2}/16`
    }))

  it('centres the attached containers on the focused network', () => {
    const topology = buildNetworkTopology({ t, hostId: 'local', network, containers: attached(3) })

    expect(node(topology, 'network:net-1').data).toMatchObject({ focused: true, href: null })
    expect(node(topology, 'container:container-0').data).toMatchObject({
      title: 'runtime-0',
      detail: '172.22.0.2',
      href: '/admin/docker/containers/local/container-0'
    })
    expect(centre(topology, 'container:container-1')).toBe(centre(topology, 'network:net-1'))
    expect(topology.edges.filter(edge => edge.target === 'network:net-1')).toHaveLength(3)
    expect(links(topology)).toContain('gateway:net-1->outbound')
  })

  it('stays on the host of the network', () => {
    const topology = buildNetworkTopology({ t, hostId: 'host-2', network, containers: attached(1) })

    expect(node(topology, 'container:container-0').data).toMatchObject({
      href: '/admin/docker/containers/host-2/container-0'
    })
  })

  it('caps the container column and counts the rest', () => {
    const topology = buildNetworkTopology({ t, hostId: 'local', network, containers: attached(11) })

    expect(topology.nodes.filter(item => item.data.kind === 'container')).toHaveLength(8)
    expect(node(topology, 'containers:more').data).toMatchObject({ title: '3 more attached' })
    expect(topology.edges.some(edge => edge.source === 'containers:more')).toBe(false)
  })

  it('draws an empty network on its own', () => {
    const topology = buildNetworkTopology({
      t,
      hostId: 'local',
      network: { ...network, internal: true },
      containers: []
    })

    expect(topology.nodes.map(item => item.id)).toEqual(['network:net-1', 'blocked:net-1'])
    expect(node(topology, 'network:net-1').x).toBe(0)
  })
})

describe('network members', () => {
  it('lists the other containers with their addresses', () => {
    const peer = { ...container, id: 'peer', names: ['orchestrator'], applicationName: null }
    const members = networkMembers({ hostId: 'host-2', id: 'container-1' }, [
      {
        network: { ...network, shortId: 'net', scope: 'local', createdAt: null } as never,
        relatedContainers: [container, peer] as never,
        inspect: { Containers: { peer: { Name: 'orchestrator', IPv4Address: '172.22.0.2/16' } } }
      }
    ])

    expect(members).toEqual({
      'net-1': [
        { key: 'peer', name: 'orchestrator', address: '172.22.0.2', href: '/admin/docker/containers/host-2/peer' }
      ]
    })
  })
})

describe('fitting a drawing in its frame', () => {
  it('centres a drawing that fits without enlarging it', () => {
    expect(fitTopology({ width: 800, height: 100 }, 1000, 300)).toEqual({ x: 100, y: 100, zoom: 1 })
  })

  it('shrinks a wide drawing to fit', () => {
    expect(fitTopology({ width: 1904, height: 72 }, 1000, 200)).toEqual({ x: 24, y: 82, zoom: 0.5 })
    const fitted = fitTopology({ width: 1200, height: 100 }, 1000, 300)
    expect(fitted.zoom).toBeCloseTo(0.793, 3)
    expect(fitted.x).toBe(24)
  })

  it('starts from the left when even the smallest zoom is too wide', () => {
    expect(fitTopology({ width: 1000, height: 72 }, 335, 200)).toEqual({ x: 24, y: 82, zoom: 0.5 })
  })
})
