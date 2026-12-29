import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireAnyFeature, requireFeature } from './features'
import { OrchestratorRequestError } from './request'
import { orchestratorSettingsClient } from './settings/client'
import { clearFeatureManifest } from './settings/feature-manifest-cache'
import type { FeatureFlagState } from '@/shared/contracts/feature-flags'

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('not-found')
  })
}))
vi.mock('./settings/client', () => ({ orchestratorSettingsClient: { getFeatures: vi.fn() } }))
vi.mock('next/server', () => ({ connection: vi.fn() }))

beforeEach(clearFeatureManifest)

describe('feature availability failures', () => {
  it('waits for a request before making a guarded feature read', async () => {
    const request = Promise.withResolvers<void>()
    vi.mocked(connection).mockReturnValueOnce(request.promise)
    const error = new OrchestratorRequestError('offline', 502)
    vi.mocked(orchestratorSettingsClient.getFeatures).mockRejectedValueOnce(error)
    const result = requireFeature('feature.workflows')
    // oxlint-disable-next-line jest/valid-expect -- awaited below, once the rejection can happen
    const failure = expect(result).rejects.toBe(error)
    try {
      expect(orchestratorSettingsClient.getFeatures).not.toHaveBeenCalled()
    } finally {
      request.resolve()
      await failure
    }
  })

  it('preserves outages instead of misreporting a disabled feature', async () => {
    const error = new OrchestratorRequestError('offline', 502)
    vi.mocked(orchestratorSettingsClient.getFeatures).mockRejectedValueOnce(error)
    await expect(requireFeature('feature.image-builder')).rejects.toBe(error)
    expect(notFound).not.toHaveBeenCalled()
  })
  it('still denies a feature that is absent from a successfully loaded registry', async () => {
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({ revision: 1, features: [] })
    await expect(requireFeature('feature.firewall')).rejects.toThrow('not-found')
  })

  it('denies an enabled feature until its owning service has applied it', async () => {
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({
      revision: 1,
      features: [
        {
          key: 'feature.display-virtual',
          enabled: true,
          supported: true,
          effective: false,
          syncStatus: 'pending'
        } as FeatureFlagState
      ]
    })
    await expect(requireFeature('feature.display-virtual', 'api')).rejects.toMatchObject({ status: 404 })
  })

  it('opens what several features use while one of them is effective', async () => {
    const feature = (key: string, effective: boolean) => ({ key, enabled: effective, supported: true, effective })
    const keys = ['feature.virtual-machines', 'feature.docker'] as const
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({
      revision: 1,
      features: [feature('feature.virtual-machines', false), feature('feature.docker', true)] as FeatureFlagState[]
    })
    await expect(requireAnyFeature(keys)).resolves.toBeUndefined()

    clearFeatureManifest()
    vi.mocked(orchestratorSettingsClient.getFeatures).mockResolvedValueOnce({
      revision: 1,
      features: [feature('feature.virtual-machines', false), feature('feature.docker', false)] as FeatureFlagState[]
    })
    await expect(requireAnyFeature(keys, 'api')).rejects.toMatchObject({ status: 404 })
  })
})
