import { describe, expect, it } from 'vitest'
import { readContainerInspect, readImageInspect, readNetworkInspect } from './docker-inspect'

describe('Docker inspect readers', () => {
  it('reads container runtime, storage and network details and ignores malformed values', () => {
    const inspect = readContainerInspect({
      State: { StartedAt: '2026-11-01T10:00:00Z', FinishedAt: '0001-01-01T00:00:00Z', ExitCode: 0, Health: 'bad' },
      RestartCount: 2,
      Config: {
        User: '',
        WorkingDir: '/data',
        Env: ['PATH=/bin', 'EMPTY', 'URL=a=b', 4],
        Entrypoint: ['/init', '-v'],
        Cmd: ['sh', '-c', 'exec app']
      },
      HostConfig: {
        RestartPolicy: { Name: 'on-failure', MaximumRetryCount: 3 },
        Privileged: true,
        Memory: 0,
        CpuQuota: 150_000,
        CpuPeriod: 100_000,
        PidMode: 'host',
        IpcMode: 'private',
        CapAdd: ['NET_ADMIN'],
        Devices: [{ PathOnHost: '/dev/dri' }],
        Tmpfs: { '/run': 'size=64m', '/data': '' }
      },
      Mounts: [
        { Type: 'volume', Name: 'profile', Source: '/var/lib/docker/volumes/profile', Destination: '/data', RW: true },
        { Type: 'bind', Source: '/host', Destination: '/ro', RW: false },
        { Type: 'bind', Source: '/missing-destination' },
        { Type: 'volume', Name: 'a'.repeat(64), Destination: '/cache', Driver: 'local', RW: true }
      ],
      NetworkSettings: {
        Networks: {
          private: {
            IPAddress: '10.0.0.4',
            IPPrefixLen: 24,
            Gateway: '10.0.0.1',
            GlobalIPv6Address: 'fd00::4',
            GlobalIPv6PrefixLen: 64,
            Aliases: ['runtime', 1, 'runtime'],
            IPAMConfig: { IPv4Address: '10.0.0.4' }
          }
        }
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
      command: 'sh -c "exec app"',
      argumentCount: 3,
      privileged: true,
      readOnlyRootfs: false,
      capabilitiesAdded: ['NET_ADMIN'],
      devices: ['/dev/dri'],
      hostNamespaces: ['pid'],
      cpuLimit: 1.5,
      memoryLimitBytes: null
    })
    expect(inspect.env).toEqual([
      { name: 'PATH', value: '/bin' },
      { name: 'EMPTY', value: '' },
      { name: 'URL', value: 'a=b' }
    ])
    const named = { anonymous: false, detail: null }
    expect(inspect.mounts).toEqual([
      { type: 'volume', source: 'profile', destination: '/data', writable: true, ...named },
      { type: 'bind', source: '/host', destination: '/ro', writable: false, ...named },
      {
        type: 'volume',
        source: 'a'.repeat(64),
        destination: '/cache',
        writable: true,
        anonymous: true,
        detail: 'local'
      },
      { type: 'tmpfs', source: null, destination: '/run', writable: true, anonymous: false, detail: 'size=64m' }
    ])
    expect(inspect.endpoints).toEqual([
      {
        network: 'private',
        ipAddress: '10.0.0.4/24',
        gateway: '10.0.0.1',
        ipv6Address: 'fd00::4/64',
        ipv6Gateway: null,
        macAddress: null,
        aliases: ['runtime'],
        fixedAddress: true
      }
    ])
  })

  it('reads a health check with its last runs, the newest first', () => {
    const { health } = readContainerInspect({
      State: {
        Health: {
          Status: 'unhealthy',
          FailingStreak: 4,
          Log: [
            { Start: '2026-11-01T10:00:00Z', End: '2026-11-01T10:00:00.250Z', ExitCode: 0, Output: '' },
            { Start: '2026-11-01T12:00:30+02:00', End: '2026-11-01T10:00:35Z', ExitCode: 1, Output: 'refused\n' }
          ]
        }
      },
      Config: { Healthcheck: { Test: ['CMD-SHELL', 'curl -f http://localhost || exit 1'], Interval: 10e9, Retries: 5 } }
    })
    expect(health).toEqual({
      status: 'unhealthy',
      failingStreak: 4,
      test: 'curl -f http://localhost || exit 1',
      intervalMs: 10_000,
      timeoutMs: 30_000,
      startPeriodMs: 0,
      retries: 5,
      runs: [
        { start: '2026-11-01T12:00:30+02:00', durationMs: 5_000, exitCode: 1, output: 'refused' },
        { start: '2026-11-01T10:00:00Z', durationMs: 250, exitCode: 0, output: null }
      ]
    })
  })

  it('knows a container without a health check from one whose check has not run', () => {
    const health = (Test: string[], Health?: unknown) =>
      readContainerInspect({ State: { Health }, Config: { Healthcheck: { Test } } }).health
    expect(readContainerInspect({ State: { Health: { Status: 'none' } } }).health).toBeNull()
    expect(health(['NONE'], { Status: 'healthy' })).toBeNull()
    expect(health([])).toBeNull()
    expect(health(['CMD', 'pg_isready', '-U', 'my user'])).toMatchObject({
      status: null,
      test: 'pg_isready -U "my user"',
      runs: []
    })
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
