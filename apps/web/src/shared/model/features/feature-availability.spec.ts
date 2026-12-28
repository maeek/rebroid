import { describe, expect, it } from 'vitest'
import { previewFeature } from '@/shared/testing/preview-features'
import { isFeatureEffective } from './feature-availability'
import type { FeatureFlagManifest, FeatureFlagState } from '@/shared/contracts/feature-flags'

const feature = (overrides: Partial<FeatureFlagState>): FeatureFlagState => ({
  ...previewFeature('feature.display-virtual', 'display', 'Virtual display.'),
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

  it('keeps Docker and Android shown while the manifest cannot be read, and only then', () => {
    expect(isFeatureEffective(null, 'feature.docker')).toBe(true)
    expect(isFeatureEffective(undefined, 'feature.android')).toBe(true)
    const off = feature({ key: 'feature.android', owner: 'android-apps', enabled: false, effective: false })
    expect(isFeatureEffective(manifest(off), 'feature.android')).toBe(false)
  })
})
