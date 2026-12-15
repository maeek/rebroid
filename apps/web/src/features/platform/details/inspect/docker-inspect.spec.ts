import { describe, expect, it } from 'vitest'
import { readContainerInspect, readImageInspect, readNetworkInspect } from './docker-inspect'

describe('Docker inspect readers', () => {
  it('reads container runtime, storage and network details and ignores malformed values', () => {
    const inspect = readContainerInspect({
      State: { StartedAt: '2026-11-01T10:00:00Z', FinishedAt: '0001-01-01T00:00:00Z', ExitCode: 0, Health: 'bad' },
      RestartCount: 2,
      Config: { User: '', WorkingDir: '/data', Env: ['PATH=/bin', 'EMPTY', 'URL=a=b', 4], Entrypoint: ['/init', '-v'] },
      HostConfig: { RestartPolicy: { Name: 'on-failure', MaximumRetryCount: 3 }, Privileged: true, Memory: 0 },
      Mounts: [
        { Type: 'volume', Name: 'profile', Source: '/var/lib/docker/volumes/profile', Destination: '/data', RW: true },
        { Type: 'bind', Source: '/host', Destination: '/ro', RW: false },
        { Type: 'bind', Source: '/missing-destination' }
      ],
      NetworkSettings: {
        Networks: { private: { IPAddress: '10.0.0.4', IPPrefixLen: 24, Gateway: '10.0.0.1', Aliases: ['runtime', 1] } }
      }
    })

    expect(inspect).toMatchObject({
      startedAt: '2026-11-01T10:00:00Z',
      finishedAt: null,
      exitCode: 0,
      health: null,
      restartPolicy: { name: 'on-failure', maximumRetries: 3 },
      restartCount: 2,
      user: null,
      workingDir: '/data',
      entrypoint: '/init -v',
      privileged: true,
      memoryLimitBytes: null
    })
    expect(inspect.env).toEqual([
      { name: 'PATH', value: '/bin' },
      { name: 'EMPTY', value: '' },
      { name: 'URL', value: 'a=b' }
    ])
    expect(inspect.mounts).toEqual([
      { type: 'volume', source: 'profile', destination: '/data', writable: true },
      { type: 'bind', source: '/host', destination: '/ro', writable: false }
    ])
    expect(inspect.endpoints).toEqual([
      { network: 'private', ipAddress: '10.0.0.4/24', gateway: '10.0.0.1', macAddress: null, aliases: ['runtime'] }
    ])
  })

  it('returns empty details for a payload that is not an object', () => {
    expect(readContainerInspect(null)).toMatchObject({ env: [], mounts: [], endpoints: [], startedAt: null })
    expect(readImageInspect('image')).toMatchObject({ env: [], exposedPorts: [], layers: null })
    expect(readNetworkInspect([])).toMatchObject({ endpoints: [], ipRanges: [] })
  })

  it('reads image configuration and network endpoints', () => {
    expect(
      readImageInspect({
        Architecture: 'arm64',
        Variant: 'v8',
        Os: 'linux',
        Config: { Cmd: ['boot'], ExposedPorts: { '5555/tcp': {} }, Volumes: { '/data': {} } },
        RootFS: { Layers: ['a', 'b'] }
      })
    ).toMatchObject({
      architecture: 'arm64/v8',
      command: 'boot',
      exposedPorts: ['5555/tcp'],
      volumes: ['/data'],
      layers: 2
    })
    expect(
      readNetworkInspect({
        IPAM: { Driver: 'default', Config: [{ Subnet: '10.0.0.0/24', IPRange: '10.0.0.128/25' }] },
        EnableIPv6: false,
        Options: { 'com.docker.network.bridge.name': 'br-rebroid', invalid: 1 },
        Containers: { abc: { Name: 'runtime', IPv4Address: '10.0.0.4/24', IPv6Address: '' } }
      })
    ).toEqual({
      ipamDriver: 'default',
      ipRanges: ['10.0.0.128/25'],
      enableIpv6: false,
      options: { 'com.docker.network.bridge.name': 'br-rebroid' },
      endpoints: [{ id: 'abc', name: 'runtime', ipv4Address: '10.0.0.4/24', ipv6Address: null, macAddress: null }]
    })
  })
})
