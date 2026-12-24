'use client'

import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { ConsolePlayerSkeleton } from '@/shared/ui/console-player/console-player-skeleton'
import { DetailFields, loadingDetailFields } from '@/shared/ui/detail-fields'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

const placeholders = loadingDetailFields(6)

export const WorkspaceLoading = () => {
  const t = useTranslations('containerWorkspaces.page.details')
  return (
    <StandardPage>
      <PageHeader page='/machines/containers/[id]' />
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
