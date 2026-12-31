import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'
import { loadMessages } from '@/i18n/load-messages'
import { containerResourceHref } from '@/shared/model/container-resource-href'
import {
  buildContainerTopology,
  buildNetworkTopology,
  fitTopology,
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

describe('container network topology', () => {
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

  it('caps the container column and counts the rest', () => {
    const topology = buildNetworkTopology({ t, hostId: 'local', network, containers: attached(11) })

    expect(topology.nodes.filter(item => item.data.kind === 'container')).toHaveLength(8)
    expect(node(topology, 'containers:more').data).toMatchObject({ title: '3 more attached' })
    expect(topology.edges.some(edge => edge.source === 'containers:more')).toBe(false)
  })
})

describe('fitting a drawing in its frame', () => {
  it('starts from the left when even the smallest zoom is too wide', () => {
    expect(fitTopology({ width: 1000, height: 72 }, 335, 200)).toEqual({ x: 24, y: 82, zoom: 0.5 })
  })
})
