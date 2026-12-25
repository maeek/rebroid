'use client'

import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'

const placeholders = loadingDetailFields(5).map((field, index) => ({ ...field, fullWidth: index === 4 }))

export const RemoteDesktopLoading = () => {
  const t = useTranslations('remoteDesktops.page.details')
  return (
    <StandardPage>
      <PageHeader
        page='/machines/remote/[id]'
        title={<PageTitleSkeleton />}
        resource={
          <Skeleton
            as='span'
            className='inline-block h-3.5 w-20 align-middle'
          />
        }
        leading={<MachineIconTile icon='desktop' />}
        description={
          <Skeleton
            as='span'
            className='inline-block h-3.5 w-48 align-middle'
          />
        }
      />
      <PageContent>
        <ConsolePlayerSkeleton />
        <Section
          surface='panel'
          title={t('title')}
        >
          <DetailFields
            fields={placeholders}
            loading
          />
        </Section>
      </PageContent>
    </StandardPage>
  )
}
