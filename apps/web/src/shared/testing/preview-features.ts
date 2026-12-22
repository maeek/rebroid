import type { FeatureFlagKey, FeatureFlagState } from '@/shared/contracts/feature-flags'

/** A feature that is on and works, as the orchestrator reports it. */
export const previewFeature = (
  key: FeatureFlagKey,
  owner: FeatureFlagState['owner'],
  description = ''
): FeatureFlagState => ({
  key,
  owner,
  description,
  control: 'runtime',
  mutable: true,
  enabled: true,
  supported: true,
  support: { status: 'available', message: '' },
  effective: true,
  syncStatus: 'applied',
  syncErrorCode: null,
  disablePolicy: 'block_new',
  lifecycle: 'permanent',
  removalCondition: null,
  revision: 1,
  dependencies: [],
  conflicts: []
})

/** Docker and Android are on unless the usage setup turned them off; without them the console hides their pages. */
export const usagePreviewFeatures: FeatureFlagState[] = [
  previewFeature(
    'feature.docker',
    'docker',
    'Docker administration pages for containers, images, networks and volumes, maintenance and image pulls.'
  ),
  {
    ...previewFeature(
      'feature.android',
      'android-apps',
      'Managed devices, External devices and Android administration.'
    ),
    disablePolicy: 'stop_active',
    dependencies: ['feature.docker']
  }
]
