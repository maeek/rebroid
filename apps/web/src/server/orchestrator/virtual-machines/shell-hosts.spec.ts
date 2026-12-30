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
const features = (virtualMachines: boolean, docker: boolean) =>
  vi.mocked(loadFeatureFlags).mockResolvedValue({
    revision: 1,
    features: [
      { ...previewFeature('feature.virtual-machines', 'virtual-machines'), effective: virtualMachines },
      { ...previewFeature('feature.docker', 'docker'), effective: docker }
    ]
  })

beforeEach(() => {
  vi.clearAllMocks()
  hosts({ id: 'local', color: 'teal' }, { id: 'attic', color: 'orange' })
  features(true, false)
})

describe('what the shell knows about the agents', () => {
  it.each([
    ['virtual machines', true, false],
    ['Docker', false, true]
  ])('lets an administrator open them while only %s is on', async (_, virtualMachines, docker) => {
    features(virtualMachines, docker)
    expect(await readShellHosts(administrator)).toEqual({
      colors: { local: 'teal', attic: 'orange' },
      openable: ['local', 'attic']
    })
  })

  it('has only the colours for any other account', async () => {
    expect(await readShellHosts({ isPlatformAdmin: false })).toEqual({
      colors: { local: 'teal', attic: 'orange' },
      openable: []
    })
  })

  it('opens none while nothing uses the agents', async () => {
    features(false, false)
    expect((await readShellHosts(administrator)).openable).toEqual([])
  })

  it("does not open Rebroid's own where no libvirt runs beside it", async () => {
    hosts({ id: 'attic', color: 'orange' })
    expect(await readShellHosts(administrator)).toEqual({
      colors: { local: 'blue', attic: 'orange' },
      openable: ['attic']
    })
  })

  it('knows nothing when the agents cannot be read', async () => {
    vi.mocked(orchestratorVirtualMachinesClient.listHosts).mockRejectedValue(new Error('down'))
    expect(await readShellHosts(administrator)).toEqual({ colors: {}, openable: [] })
  })
})
