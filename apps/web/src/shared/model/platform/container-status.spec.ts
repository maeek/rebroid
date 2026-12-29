import { describe, expect, it } from 'vitest'
import { publishedPortHref, publishedPorts } from './container-ports'
import { containerProject, readContainerStatus } from './container-status'

describe('readContainerStatus', () => {
  it.each([
    ['Up 3 hours (healthy)', { health: 'healthy', seconds: 10_800, exitCode: null }],
    ['Up About an hour (unhealthy)', { health: 'unhealthy', seconds: 3_600, exitCode: null }],
    ['Up Less than a second (health: starting)', { health: 'starting', seconds: 0, exitCode: null }],
    ['Up 2 weeks (Paused)', { health: null, seconds: 1_209_600, exitCode: null }],
    ['Exited (137) About a minute ago', { health: null, seconds: 60, exitCode: 137 }],
    ['Created', { health: null, seconds: null, exitCode: null }]
  ])('reads %s', (status, expected) => expect(readContainerStatus(status)).toEqual(expected))

  it('names the Compose project from its label', () => {
    expect(containerProject({ labels: { 'com.docker.compose.project': 'media' } })).toBe('media')
    expect(containerProject({ labels: {} })).toBeNull()
  })
})

describe('publishedPorts', () => {
  it('lists each published port once and marks what only the host reaches', () => {
    const ports = publishedPorts([
      { ip: '::', privatePort: 443, publicPort: 8443, type: 'tcp' },
      { ip: '0.0.0.0', privatePort: 443, publicPort: 8443, type: 'tcp' },
      { ip: '127.0.0.1', privatePort: 5432, publicPort: 5432, type: 'tcp' },
      { ip: '0.0.0.0', privatePort: 53, publicPort: 53, type: 'udp' },
      { ip: null, privatePort: 9000, publicPort: null, type: 'tcp' }
    ])
    expect(ports.map(({ label, loopback }) => [label, loopback])).toEqual([
      ['53:53/udp', false],
      ['5432:5432', true],
      ['8443:443', false]
    ])
    expect(publishedPortHref(ports[2]!, 'server.lan')).toBe('https://server.lan:8443')
  })

  it('reaches a port that is published on every address as well as on the loopback one', () => {
    const [port] = publishedPorts([
      { ip: '0.0.0.0', privatePort: 80, publicPort: 80, type: 'tcp' },
      { ip: '127.0.0.1', privatePort: 80, publicPort: 80, type: 'tcp' }
    ])
    expect(port?.loopback).toBe(false)
  })
})
