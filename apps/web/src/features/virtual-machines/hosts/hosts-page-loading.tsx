'use client'

import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { dockerOnHosts } from '@/shared/model/features/host-features'
import { HostsPageClient } from './hosts-page-client'

export const HostsPageLoading = () => {
  const { getFeature, isFeatureEnabled } = useFeatureFlags()
  return (
    <HostsPageClient
      featureEnabled={isFeatureEnabled('feature.virtual-machines')}
      {...dockerOnHosts(getFeature('feature.docker'))}
    />
  )
}
