'use client'

import { SystemResourcesSkeleton } from '@/features/platform/system/system-resources-page-skeleton'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { PlatformPageRefreshButton } from '@/shared/ui/actions/platform-page-refresh-button'
import { visibleOptionalServiceIds } from './service-definitions'
import { ServicesGrid } from './services-grid'
import { ServicesPageLayout, ServicesSection } from './services-page-layout'

export const ServicesInventorySkeleton = () => {
  const { getFeature } = useFeatureFlags()
  const requiredServiceCount = 3
  return (
    <ServicesPageLayout
      breadcrumbRefresh={
        <PlatformPageRefreshButton
          disabled
          onRefresh={() => undefined}
        />
      }
    >
      <SystemResourcesSkeleton>
        <ServicesSection>
          <ServicesGrid
            rows={[]}
            loadingRowCount={requiredServiceCount + visibleOptionalServiceIds(getFeature).length}
            onActivate={() => undefined}
          />
        </ServicesSection>
      </SystemResourcesSkeleton>
    </ServicesPageLayout>
  )
}
