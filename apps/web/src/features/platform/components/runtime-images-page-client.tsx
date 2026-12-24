'use client'

import { useMemo, type ReactNode } from 'react'
import { IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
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
      <RuntimeImagePullForm
        grid={imagesGrid}
        onPulled={refresh.onRefresh}
      />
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
  const t = useTranslations('platform.images')
  const { isFeatureEnabled } = useFeatureFlags()
  return (
    <RuntimeInventoryPage
      resource='images'
      refresh={refresh}
      actions={
        isFeatureEnabled('feature.image-builder') && (
          <Button asChild>
            <Link href={pagePath('/admin/docker/images/build')}>
              <IconPlus className='size-4' />
              {t('buildImage')}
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
  const t = useTranslations('platform')
  const tUsage = useTranslations('platform.images')
  const columns = useMemo(() => createImageColumns(t, tUsage), [t, tUsage])
  return (
    <RuntimeImagesPage>
      <RuntimeImagePullForm loading />
      <RuntimeInventoryLoadingSection
        actionLabels={[t('inventory.removeSelected')]}
        columns={columns}
        searchScope='images'
        searchPlaceholder={t('inventory.search.images')}
      />
    </RuntimeImagesPage>
  )
}
