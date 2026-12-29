import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { orchestratorPlatformClient } from '@/server/orchestrator/platform/client'
import { previewFeature } from '@/shared/testing/preview-features'
import { dockerHostState, withShownState } from './host-docker-state'
import type { DockerHost } from '@/shared/contracts/platform'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('@/server/orchestrator/platform/client', () => ({ orchestratorPlatformClient: { listDockerHosts: vi.fn() } }))

const agent = { version: '0.9.0', address: '192.0.2.10', duplicate: null, services: ['engine'] }
const host = (overrides: Partial<VirtualMachineHost> = {}): VirtualMachineHost => ({
  id: 'lab-1',
  name: 'Lab',
  kind: 'agent',
  enabled: true,
  virtualMachines: true,
  docker: true,
  agent,
  openEnrolment: null,
  color: 'teal',
  ssh: null,
  state: { state: 'disabled' },
  ...overrides
})
const engine = (overrides: Partial<DockerHost> = {}): DockerHost => ({
  id: 'lab-1',
  name: 'Lab',
  isLocal: false,
  state: 'connected',
  reason: null,
  since: '2026-12-29T10:00:00Z',
  engine: null,
  ...overrides
})
const features = (...keys: ('feature.virtual-machines' | 'feature.docker')[]) =>
  vi.mocked(loadFeatureFlags).mockResolvedValue({
    revision: 1,
    features: keys.map(key => previewFeature(key, key === 'feature.docker' ? 'docker' : 'virtual-machines'))
  })

beforeEach(() => vi.clearAllMocks())

describe('the state of a host', () => {
  it.each([
    ['its Docker answers', host(), engine(), 'connected'],
    ['its Docker is silent', host(), engine({ state: 'unreachable', reason: 'No answer.' }), 'unreachable'],
    ['its agent serves no Docker', host(), undefined, 'connected'],
    ['its agent is away', host({ agent: null }), engine({ state: 'unreachable' }), 'unreachable'],
    [
      'its command was not used yet',
      host({ agent: null, openEnrolment: { refusal: null } }),
      undefined,
      'not-enrolled'
    ],
    ['it is turned off', host({ enabled: false }), engine(), 'disabled'],
    ['it is reached over SSH', host({ kind: 'ssh', agent: null }), undefined, 'disabled'],
    ["it is Rebroid's own", host({ id: 'local', kind: 'local', agent: null }), engine({ id: 'local' }), 'connected']
  ])('while only Docker is on and %s', (_, subject, answer, state) => {
    expect(dockerHostState(subject, answer).state).toBe(state)
  })

  it('comes from Docker only while virtual machines are off', async () => {
    vi.mocked(orchestratorPlatformClient.listDockerHosts).mockResolvedValue([engine()])
    features('feature.docker')
    expect((await withShownState([host()]))[0]?.state.state).toBe('connected')

    vi.mocked(orchestratorPlatformClient.listDockerHosts).mockClear()
    features('feature.docker', 'feature.virtual-machines')
    expect((await withShownState([host()]))[0]?.state.state).toBe('disabled')
    expect(orchestratorPlatformClient.listDockerHosts).not.toHaveBeenCalled()
  })
  it('comes from Docker for an agent whose own virtual machines are off', async () => {
    vi.mocked(orchestratorPlatformClient.listDockerHosts).mockResolvedValue([engine()])
    features('feature.docker', 'feature.virtual-machines')
    const other = host({ id: 'lab-2' })
    const shown = await withShownState([host({ virtualMachines: false }), other])
    expect(shown.map(({ state }) => state.state)).toEqual(['connected', 'disabled'])
    expect(shown[1]).toBe(other)
  })

  it('needs no Docker for the state of an agent', async () => {
    features('feature.virtual-machines')
    expect((await withShownState([host({ virtualMachines: false })]))[0]?.state.state).toBe('connected')
    expect(orchestratorPlatformClient.listDockerHosts).not.toHaveBeenCalled()
  })
})
