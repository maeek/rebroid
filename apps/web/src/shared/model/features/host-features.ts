import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'

/** What uses the hosts. Their pages are there while either is on: an agent serves libvirt, Docker or both. */
export const hostFeatures = ['feature.virtual-machines', 'feature.docker'] as const satisfies FeatureFlagKey[]
