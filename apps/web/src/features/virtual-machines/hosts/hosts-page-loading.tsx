'use client'

import { useTranslations } from 'next-intl'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { HostsGrid } from './hosts-grid'

const none = new Map<string, number>()

export const HostsPageLoading = () => {
  const t = useTranslations('virtualMachines.hosts')
  const navigation = useTranslations('shell.navigation')
  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        section={{ label: navigation('groups.virtualMachines') }}
        title={t('title')}
        description={t('description')}
      />
      <PageContent>
        <HostsGrid
          hosts={[]}
          machineCounts={none}
          loading
          onAdd={() => undefined}
        />
      </PageContent>
    </StandardPage>
  )
}
