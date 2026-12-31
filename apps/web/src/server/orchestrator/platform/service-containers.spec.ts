import { describe, expect, it, vi } from 'vitest'
import { requireAdmin } from '@/server/auth/authorization'
import { OrchestratorRequestError } from '@/server/orchestrator/request'
import { readFeatureManifest } from '@/server/orchestrator/settings/feature-manifest-cache'
import { orchestratorPlatformClient } from './client'
import { loadServiceContainers, resolveServiceContainers } from './service-containers'
import type { OrchestratorHealth } from '@/shared/contracts/diagnostics'
import type { PlatformContainer } from '@/shared/contracts/platform'

vi.mock('next/navigation', () => ({ unstable_rethrow: vi.fn() }))
vi.mock('@/server/auth/authorization', () => ({ requireAdmin: vi.fn() }))
vi.mock('@/server/orchestrator/settings/feature-manifest-cache', () => ({ readFeatureManifest: vi.fn() }))
vi.mock('./client', () => ({ orchestratorPlatformClient: { listPlatformContainers: vi.fn() } }))

const container = (id: string, name: string, service: string, project = 'rebroid'): PlatformContainer => ({
  id,
  shortId: id.slice(0, 12),
  names: [name],
  image: '',
  imageId: '',
  command: '',
  createdAt: '2026-11-12T12:00:00.000Z',
  state: 'running',
  status: 'Up',
  labels: { 'com.docker.compose.project': project, 'com.docker.compose.service': service },
  managed: false,
  orphaned: false,
  applicationId: null,
  component: null,
  ports: [],
  networks: []
})

describe('service connection containers', () => {
  it('finds a separately run orchestrator by its endpoint', () => {
    const containers = [
      container('web-container-id', 'rebroid-web', 'web'),
      container('orchestrator-id', 'rebroid-orchestrator', 'orchestrator'),
      container('other-orchestrator', 'other-orchestrator', 'orchestrator', 'other')
    ]
    expect(
      resolveServiceContainers(containers, {
        webHostname: containers[0].shortId,
        orchestratorEndpoint: 'http://orchestrator:4100'
      }).orchestrator
    ).toEqual({ id: 'orchestrator-id', name: 'rebroid-orchestrator' })
  })

  const health = { services: { docker: { ok: true } } } as OrchestratorHealth

  it('keeps connection pages available when the optional Docker inventory read times out', async () => {
    vi.mocked(requireAdmin).mockClear()
    vi.mocked(readFeatureManifest, { partial: true, deep: true }).mockResolvedValue({
      features: [{ key: 'feature.docker', effective: true }]
    })
    vi.mocked(orchestratorPlatformClient.listPlatformContainers).mockRejectedValue(
      new OrchestratorRequestError('timeout', 504)
    )

    await expect(loadServiceContainers(health)).resolves.toEqual({})
    expect(requireAdmin).toHaveBeenCalledOnce()
    expect(orchestratorPlatformClient.listPlatformContainers).toHaveBeenCalledWith('local', expect.any(AbortSignal))
  })
})
