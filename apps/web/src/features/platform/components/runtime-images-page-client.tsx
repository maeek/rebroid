'use client'

import { useState } from 'react'
import { IconDownload, IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useFeatureFlags } from '@/shared/model/features/feature-flags-context'
import { pagePath } from '@/shared/navigation/path'
import { useInventoryPage, type InventorySource } from '../hooks/use-inventory-page'
import { CheckUpdatesButton } from './check-updates-button'
import { RuntimeImagePullDialog } from './runtime-image-pull-form'
import { RuntimeImagesSection } from './runtime-images-section'
import { RuntimeInventoryPage } from './runtime-inventory-page'
import { useRuntimeImagePulls } from './use-runtime-image-pull'
import type { PlatformImagesGridResult } from '@/shared/contracts/platform'

const noImages: PlatformImagesGridResult = {
  items: [],
  hosts: [],
  unavailableHosts: [],
  facets: { android: false, androidVersions: [], architectures: [] }
}

export const RuntimeImagesPageClient = ({ source }: { source?: InventorySource<PlatformImagesGridResult> }) => {
  const t = useTranslations('platform')
  const { isFeatureEnabled } = useFeatureFlags()
  const page = useInventoryPage('images', source, noImages)
  const pulls = useRuntimeImagePulls(page.refresh.onRefresh, page.list.grid.hosts)
  const [pullOpen, setPullOpen] = useState(false)

  return (
    <RuntimeInventoryPage
      resource='images'
      page={page}
      actions={
        <>
          <CheckUpdatesButton
            resource='images'
            onChecked={page.refresh.onRefresh}
          />
          <Button
            type='button'
            variant='secondary'
            onClick={() => setPullOpen(true)}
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
      <RuntimeImagesSection
        {...page.list}
        pulls={pulls}
      />
      <RuntimeImagePullDialog
        open={pullOpen}
        grid={page.list.grid}
        onOpenChange={setPullOpen}
        onPull={pulls.request}
      />
    </RuntimeInventoryPage>
  )
}

export const RuntimeImagesPageLoading = () => <RuntimeImagesPageClient />
