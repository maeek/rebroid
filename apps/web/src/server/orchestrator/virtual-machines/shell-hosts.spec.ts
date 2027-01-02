import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { previewFeature } from '@/shared/testing/preview-features'
import { orchestratorVirtualMachinesClient } from './client'
import { readShellHosts } from './shell-hosts'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'

vi.mock('@/server/orchestrator/features', () => ({ loadFeatureFlags: vi.fn() }))
vi.mock('./client', () => ({ orchestratorVirtualMachinesClient: { listHosts: vi.fn() } }))

const administrator = { isPlatformAdmin: true }
const hosts = (...list: { id: string; color: string }[]) =>
  vi.mocked(orchestratorVirtualMachinesClient.listHosts).mockResolvedValue(list as VirtualMachineHost[])
const features = (virtualMachines: boolean, docker: boolean, agents = true) =>
  vi.mocked(loadFeatureFlags).mockResolvedValue({
    revision: 1,
    features: [
      { ...previewFeature('feature.virtual-machines', 'virtual-machines'), effective: virtualMachines },
      { ...previewFeature('feature.docker', 'docker'), effective: docker },
      { ...previewFeature('feature.agents', 'host-agents'), effective: agents }
    ]
  })

beforeEach(() => {
  vi.clearAllMocks()
  hosts({ id: 'local', color: 'teal' }, { id: 'attic', color: 'orange' })
  features(true, false)
})

describe('what the shell knows about the agents', () => {
  it('has only the colours for any other account', async () => {
    expect(await readShellHosts({ isPlatformAdmin: false })).toEqual({
      colors: { local: 'teal', attic: 'orange' },
      openable: [],
      localName: null
    })
  })

  it('opens them also while nothing uses them yet, because the first one may bring Docker', async () => {
    features(false, false)
    expect((await readShellHosts(administrator)).openable).toEqual(['local', 'attic'])
  })

  it('opens none while agents are off', async () => {
    expect((await readShellHosts(administrator)).openable).toEqual(['local', 'attic'])
    features(true, true, false)
    expect((await readShellHosts(administrator)).openable).toEqual([])
  })
})
