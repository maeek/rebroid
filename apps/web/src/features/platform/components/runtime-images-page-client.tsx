'use client'

import { useMemo, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { RuntimeImagePullForm } from './runtime-image-pull-form'
import { RuntimeImagesSection } from './runtime-images-section'
import { createImageColumns } from './runtime-images-table-parts'
import { RuntimeInventoryLoadingSection } from './runtime-inventory-loading-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import type { PlatformImagesGridResult, PlatformImagesGridQuery } from '@/shared/contracts/platform'

export const RuntimeImagesPageClient = ({
  imagesGrid,
  gridQuery
}: {
  imagesGrid: PlatformImagesGridResult
  gridQuery: PlatformImagesGridQuery
}) => {
  const refresh = useInventoryRefresh(imagesGrid)

  return (
    <RuntimeImagesPage refresh={refresh}>
      <RuntimeImagePullForm onPulled={refresh.onRefresh} />
      <RuntimeImagesSection
        imagesGrid={imagesGrid}
        gridQuery={gridQuery}
      />
    </RuntimeImagesPage>
  )
}

const RuntimeImagesPage = ({
  refresh,
  children
}: {
  refresh?: ReturnType<typeof useInventoryRefresh>
  children: ReactNode
}) => {
  const { isFeatureEnabled } = useFeatureFlags()
  return (
    <RuntimeInventoryPage
      resource='images'
      refresh={refresh}
      actions={
        isFeatureEnabled('feature.image-builder') && (
          <Button asChild>
            <Link href='/runtime/images/build'>
              <IconPlus className='size-4' />
              Build image
            </Link>
          </Button>
        )
      }
    >
      {children}
    </RuntimeInventoryPage>
  )
}

export const RuntimeImagesPageLoading = () => {
  const columns = useMemo(() => createImageColumns(), [])
  return (
    <RuntimeImagesPage>
      <RuntimeImagePullForm loading />
      <RuntimeInventoryLoadingSection
        actionLabels={['Remove selected']}
        columns={columns}
        searchScope='images'
        searchPlaceholder='Search images'
      />
    </RuntimeImagesPage>
  )
}
