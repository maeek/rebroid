'use client'

import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { HostsPageClient } from './hosts-page-client'

export const HostsPageLoading = () => {
  const { isFeatureEnabled } = useFeatureFlags()
  return (
    <HostsPageClient
      featureEnabled={isFeatureEnabled('feature.virtual-machines')}
      dockerEnabled={isFeatureEnabled('feature.docker')}
    />
  )
}
