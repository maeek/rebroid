'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { IconDownload, IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useInventoryRefresh } from '@/hooks/use-router-refresh'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { CheckUpdatesButton } from './check-updates-button'
import { RuntimeImagePullDialog } from './runtime-image-pull-form'
import { RuntimeImagesSection } from './runtime-images-section'
import { createImageColumns } from './runtime-images-table-parts'
import { RuntimeInventoryLoadingSection } from './runtime-inventory-loading-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import { useRuntimeImagePulls } from './use-runtime-image-pull'
import type { PlatformImagesGridResult, PlatformImagesGridQuery } from '@/shared/contracts/platform'

export const RuntimeImagesPageClient = ({
  grid,
  gridQuery
}: {
  grid: PlatformImagesGridResult
  gridQuery: PlatformImagesGridQuery
}) => {
  const refresh = useInventoryRefresh(grid)
  const pulls = useRuntimeImagePulls(refresh.onRefresh)
  const [pullOpen, setPullOpen] = useState(false)

  return (
    <RuntimeImagesPage
      refresh={refresh}
      onPull={() => setPullOpen(true)}
    >
      <RuntimeImagesSection
        grid={grid}
        gridQuery={gridQuery}
        pulls={pulls}
      />
      <RuntimeImagePullDialog
        open={pullOpen}
        grid={grid}
        onOpenChange={setPullOpen}
        onPull={pulls.request}
      />
    </RuntimeImagesPage>
  )
}

const RuntimeImagesPage = ({
  refresh,
  onPull,
  children
}: {
  refresh?: ReturnType<typeof useInventoryRefresh>
  onPull?: () => void
  children: ReactNode
}) => {
  const t = useTranslations('platform')
  const { isFeatureEnabled } = useFeatureFlags()
  return (
    <RuntimeInventoryPage
      resource='images'
      refresh={refresh}
      actions={
        <>
          <CheckUpdatesButton
            resource='images'
            onChecked={refresh?.onRefresh}
          />
          <Button
            type='button'
            variant='secondary'
            disabled={!onPull}
            onClick={onPull}
          >
            <IconDownload className='size-4' />
            {t('imagePull.title')}
          </Button>
          {isFeatureEnabled('feature.image-builder') ? (
            <Button asChild>
              <Link href={pagePath('/admin/docker/images/build')}>
                <IconPlus className='size-4' />
                {t('images.buildImage')}
              </Link>
            </Button>
          ) : null}
        </>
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
      <RuntimeInventoryLoadingSection
        resource='images'
        columns={columns}
      />
    </RuntimeImagesPage>
  )
}
