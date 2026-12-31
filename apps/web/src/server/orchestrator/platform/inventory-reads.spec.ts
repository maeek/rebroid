import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { orchestratorAppCatalogClient } from '../applications/catalog-client'
import { orchestratorPlatformClient } from './client'
import { readPlatformVolumes } from './inventory-reads'
import type { DockerHost } from '@/shared/contracts/platform'

vi.mock('server-only', () => ({}))
vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl')
  const { loadMessages } = await import('@/i18n/load-messages')
  return {
    getTranslations: (namespace?: string) =>
      Promise.resolve(createTranslator({ locale: 'en', messages: loadMessages('en'), namespace: namespace as never }))
  }
})
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('../applications/catalog-client', () => ({
  orchestratorAppCatalogClient: { listApplicationSummaries: vi.fn() }
}))
vi.mock('./client', () => ({
  orchestratorPlatformClient: { listDockerHosts: vi.fn(), listPlatformVolumes: vi.fn() }
}))

const host = (id: string, name: string): DockerHost => ({
  id,
  name,
  isLocal: id === 'local',
  state: 'connected',
  reason: null,
  since: null,
  engine: null
})

beforeEach(() => {
  vi.mocked(requireAdmin)
    .mockReset()
    .mockResolvedValue(undefined as never)
  vi.mocked(orchestratorAppCatalogClient.listApplicationSummaries).mockReset()
  vi.mocked(orchestratorPlatformClient.listPlatformVolumes).mockReset()
  vi.mocked(orchestratorPlatformClient.listDockerHosts)
    .mockReset()
    .mockResolvedValue([host('local', 'This host')])
})

describe('readPlatformVolumes', () => {
  it('checks authorization before reading anything', async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error('Forbidden'))

    await expect(readPlatformVolumes()).rejects.toThrow('Forbidden')
    expect(orchestratorPlatformClient.listDockerHosts).not.toHaveBeenCalled()
    expect(orchestratorPlatformClient.listPlatformVolumes).not.toHaveBeenCalled()
    expect(orchestratorAppCatalogClient.listApplicationSummaries).not.toHaveBeenCalled()
  })
})
