import { describe, expect, it } from 'vitest'
import { isFeatureEffective } from './feature-availability'
import type { FeatureFlagManifest, FeatureFlagState } from '@/shared/contracts/feature-flags'

const feature = (overrides: Partial<FeatureFlagState>): FeatureFlagState => ({
  key: 'feature.display-virtual',
  owner: 'display',
  description: 'Virtual display.',
  revision: 1,
  control: 'runtime',
  mutable: true,
  enabled: true,
  supported: true,
  effective: true,
  syncStatus: 'applied',
  disablePolicy: 'block_new',
  lifecycle: 'permanent',
  removalCondition: null,
  dependencies: [],
  conflicts: [],
  ...overrides
})

const manifest = (state: FeatureFlagState): FeatureFlagManifest => ({ revision: 1, features: [state] })

describe('isFeatureEffective', () => {
  it('admits an effective feature', () => {
    expect(isFeatureEffective(manifest(feature({})), 'feature.display-virtual')).toBe(true)
  })

  it('denies an enabled and supported feature the owning service has not applied yet', () => {
    const pending = feature({ effective: false, syncStatus: 'pending' })
    expect(isFeatureEffective(manifest(pending), 'feature.display-virtual')).toBe(false)
  })

  it('denies a missing manifest or an absent feature', () => {
    expect(isFeatureEffective(null, 'feature.display-virtual')).toBe(false)
    expect(isFeatureEffective(manifest(feature({})), 'feature.workflows')).toBe(false)
  })
})
