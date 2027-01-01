import { beforeEach, expect, it, vi } from 'vitest'
import { orchestratorPlatformClient } from './client'
import { readContainerGlance, readImageGlance, readNetworkGlance, readVolumeGlance } from './glance-reads'

vi.mock('server-only', () => ({}))
vi.mock('@/server/auth/acting-admin', () => ({ requireActingAdmin: vi.fn() }))
vi.mock('./docker-hosts', () => ({ askDockerHost: (_hostId: string, ask: () => unknown) => ask() }))
vi.mock('./client', () => ({
  orchestratorPlatformClient: {
    getPlatformContainer: vi.fn(),
    getPlatformImage: vi.fn(),
    getPlatformNetwork: vi.fn(),
    getPlatformVolume: vi.fn()
  }
}))

const secret = 'hunter2'
const env = [`PASSWORD=${secret}`]
const options = { password: secret }
const container = { id: 'c1', shortId: 'c1', names: ['web'], state: 'running', labels: { token: secret } }

beforeEach(() => {
  const client = vi.mocked(orchestratorPlatformClient)
  const answers = {
    getPlatformContainer: {
      inspect: {
        Config: { Env: env, Labels: { token: secret }, Healthcheck: { Test: ['CMD', 'check', secret] } },
        State: {
          Status: 'running',
          Health: { Status: 'unhealthy', FailingStreak: 2, Log: [{ ExitCode: 1, Output: secret }] }
        },
        Mounts: [{ Type: 'volume', Name: 'data', Destination: '/data', RW: true }]
      }
    },
    getPlatformImage: { inspect: { Config: { Env: env, Labels: { token: secret } } }, relatedContainers: [container] },
    getPlatformNetwork: { inspect: { Options: options, Labels: options }, relatedContainers: [container] },
    getPlatformVolume: {
      inspect: { Mountpoint: '/volumes/data', Options: options, Labels: options },
      relatedContainers: [container]
    }
  }
  for (const [name, answer] of Object.entries(answers)) {
    vi.mocked(client[name as keyof typeof answers]).mockResolvedValue(answer as never)
  }
})

it.each([
  ['container', readContainerGlance, { health: { status: 'unhealthy', failingStreak: 2 } }],
  ['image', readImageGlance, { variableCount: 1 }],
  ['network', readNetworkGlance, { containers: [{ id: 'c1', name: 'web' }] }],
  ['volume', readVolumeGlance, { containers: [{ mounts: [{ destination: '/data', writable: true }] }] }]
] as const)('says what the panel shows of a %s and leaves out what may be a secret', async (_kind, read, shown) => {
  const glance = await read({ hostId: 'local', id: 'data' })
  expect(glance).toMatchObject(shown)
  expect(JSON.stringify(glance)).not.toContain(secret)
})
