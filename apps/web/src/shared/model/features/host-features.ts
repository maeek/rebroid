import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

/** What uses the hosts: an agent serves libvirt, Docker or both. */
export const hostFeatures = ['feature.virtual-machines', 'feature.docker'] as const satisfies FeatureFlagKey[]

/** Whether the pages of the hosts are there: agents are on, and something uses them. */
export const areHostPagesOn = (isOn: (feature: FeatureFlagKey) => boolean) =>
  isOn('feature.agents') && hostFeatures.some(isOn)
