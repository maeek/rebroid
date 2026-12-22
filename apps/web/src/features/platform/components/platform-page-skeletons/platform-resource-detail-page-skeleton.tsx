'use client'

import { usePathname } from 'next/navigation'
import { readPlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeImagePageContent } from '../../details/runtime-image-detail'
import { RuntimeNetworkPageContent } from '../../details/runtime-network-detail'
import { RuntimeVolumePageContent } from '../../details/runtime-volume-detail'

const useResourceView = () => readPlatformResourceView(usePathname().split('/').at(-1))

export const RuntimeNetworkDetailPageLoading = () => (
  <StandardPage className='gap-2'>
    <RuntimeNetworkPageContent
      loading
      view={useResourceView()}
    />
  </StandardPage>
)

export const RuntimeImageDetailPageLoading = () => (
  <StandardPage className='gap-2'>
    <RuntimeImagePageContent
      loading
      view={useResourceView()}
    />
  </StandardPage>
)

export const RuntimeVolumeDetailPageLoading = () => (
  <StandardPage className='gap-2'>
    <RuntimeVolumePageContent
      loading
      view={useResourceView()}
    />
  </StandardPage>
)
