'use client'

import { Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { readPlatformResourceView } from '@/shared/model/platform/platform-resource-view'
import { StandardPage } from '@/shared/ui/page/page-layout'
import { RuntimeImagePageContent } from '../../details/runtime-image-detail'
import { RuntimeNetworkPageContent } from '../../details/runtime-network-detail'
import { RuntimeVolumePageContent } from '../../details/runtime-volume-detail'

const useResourceView = () => readPlatformResourceView(useSearchParams().get('view'))

const NetworkLoading = () => (
  <RuntimeNetworkPageContent
    loading
    view={useResourceView()}
  />
)

const VolumeLoading = () => (
  <RuntimeVolumePageContent
    loading
    view={useResourceView()}
  />
)

const ImageLoading = () => (
  <RuntimeImagePageContent
    loading
    view={useResourceView()}
  />
)

export const RuntimeNetworkDetailPageLoading = () => (
  <StandardPage className='gap-2'>
    <Suspense fallback={<RuntimeNetworkPageContent loading />}>
      <NetworkLoading />
    </Suspense>
  </StandardPage>
)

export const RuntimeImageDetailPageLoading = () => (
  <StandardPage className='gap-2'>
    <Suspense fallback={<RuntimeImagePageContent loading />}>
      <ImageLoading />
    </Suspense>
  </StandardPage>
)

export const RuntimeVolumeDetailPageLoading = () => (
  <StandardPage className='gap-2'>
    <Suspense fallback={<RuntimeVolumePageContent loading />}>
      <VolumeLoading />
    </Suspense>
  </StandardPage>
)
