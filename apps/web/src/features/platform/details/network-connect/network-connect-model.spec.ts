import { describe, expect, it } from 'vitest'
import { containersFor, emptyConnection, readConnection } from './network-connect-model'
import type { NetworkCandidateContainer, PlatformNetwork } from '@/shared/contracts/platform'

const network = (name: string, facts: Partial<PlatformNetwork> = {}): PlatformNetwork => ({
  id: `${name}-id`,
  shortId: name,
  name,
  driver: 'bridge',
  scope: 'local',
  createdAt: null,
  internal: false,
  attachable: false,
  ingress: false,
  labels: {},
  managed: false,
  containers: [],
  subnets: ['172.20.0.0/24'],
  gateways: ['172.20.0.1'],
  ...facts
})

const container = (name: string, facts: Partial<NetworkCandidateContainer> = {}): NetworkCandidateContainer => ({
  id: `${name}-id`,
  shortId: name,
  names: [name],
  image: 'nginx',
  state: 'running',
  networks: ['bridge'],
  managed: false,
  applicationId: null,
  ownService: false,
  ...facts
})

const names = (list: { name?: string; names?: string[] }[]) => list.map(item => item.name ?? item.names?.[0])

describe('what can be connected', () => {
  it('offers a network the containers that Docker alone looks after and that are not in it', () => {
    const containers = [
      container('web'),
      container('stopped', { state: 'exited' }),
      container('detached', { networks: [] }),
      container('device', { managed: true, applicationId: 'one' }),
      container('rebroid', { ownService: true }),
      container('leaving', { state: 'removing' }),
      container('member', { networks: ['shop'] })
    ]
    expect(names(containersFor(network('shop'), containers))).toEqual(['detached', 'stopped', 'web'])
  })
})

describe('the connection that is sent', () => {
  it('finds what the network would refuse', () => {
    const problemOf = (ipv4Address: string) =>
      readConnection({ ...emptyConnection, ipv4Address }, network('shop')).addresses[0].problem
    expect(problemOf('172.20.0')).toBe('not-an-address')
    expect(problemOf('10.0.0.4')).toBe('outside-subnets')
    expect(problemOf('172.20.0.1')).toBe('gateway')
    const named = (aliases: string[]) => readConnection({ ...emptyConnection, aliases }, network('shop')).aliasesInvalid
    expect(named(['store', 'shop.local'])).toBe(false)
    expect(named(['-store'])).toBe(true)
    expect(named(Array.from({ length: 33 }, (_, index) => `n${index}`))).toBe(true)
  })
})
