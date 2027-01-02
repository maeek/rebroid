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
  enabled: true,
  supported: true,
  support: { status: 'available', message: '' },
  effective: true,
  syncStatus: 'applied',
  syncErrorCode: null,
  disablePolicy: 'block_new',
  revision: 1,
  dependencies: []
})

/** Docker, Android and agents are on unless someone turned them off; without them the console hides their pages. */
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
  },
  {
    ...previewFeature(
      'feature.agents',
      'host-agents',
      'Virtual machines and Docker on other servers, through an agent there or over SSH.'
    ),
    disablePolicy: 'stop_active'
  }
]
