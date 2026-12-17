'use client'

import { useTranslations } from 'next-intl'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'

export const HostPageLoading = () => {
  const t = useTranslations('virtualMachines.hosts')
  const navigation = useTranslations('shell.navigation')
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        section={{ label: navigation('groups.virtualMachines') }}
        trail={[{ label: t('title'), href: '/virtual-machines/hosts' }]}
        title={<Skeleton className='h-7 w-48' />}
        breadcrumbLabel={<Skeleton className='h-4 w-24' />}
      />
      <PageContent>
        <Skeleton className='h-72 w-full' />
      </PageContent>
    </StandardPage>
  )
}
