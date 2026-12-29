'use client'

import { useRouteSection } from '@/hooks/use-route-section'
import { platformResourceSections, volumeResourceSections } from '@/shared/model/platform/platform-resource-view'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeImagePageContent } from '../../details/runtime-image-detail'
import { RuntimeNetworkPageContent } from '../../details/runtime-network-detail'
import { RuntimeVolumePageContent } from '../../details/runtime-volume-detail'

export const RuntimeNetworkDetailPageLoading = () => (
  <StandardPage className='gap-2'>
    <RuntimeNetworkPageContent
      loading
      view={useRouteSection(platformResourceSections)}
    />
  </StandardPage>
)

export const RuntimeImageDetailPageLoading = () => (
  <StandardPage className='gap-2'>
    <RuntimeImagePageContent
      loading
      view={useRouteSection(platformResourceSections)}
    />
  </StandardPage>
)

export const RuntimeVolumeDetailPageLoading = () => (
  <StandardPage className='gap-2'>
    <RuntimeVolumePageContent
      loading
      view={useRouteSection(volumeResourceSections)}
    />
  </StandardPage>
)
