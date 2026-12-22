'use client'

import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { BadgesSkeleton, BreadcrumbSkeleton, FieldsPanelSkeleton, SettingsSkeleton } from '../loading/vm-skeletons'

/** A host's page before its read: the heading, then the overview's panels or the connection settings. */
export const HostPageLoading = () => {
  const t = useTranslations('virtualMachines.hosts')
  const navigation = useTranslations('shell.navigation')
  const settings = usePathname().endsWith('/settings')
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        section={{ label: navigation('groups.virtualMachines') }}
        trail={[{ label: t('title'), href: '/virtual-machines/hosts' }]}
        title={<PageTitleSkeleton />}
        breadcrumbLabel={<BreadcrumbSkeleton />}
        badges={<BadgesSkeleton />}
      />
      <PageContent>
        {settings ? (
          <SettingsSkeleton groups={[2, 1, 1]} />
        ) : (
          <>
            <FieldsPanelSkeleton
              fields={4}
              titleWidth='w-24'
            />
            <FieldsPanelSkeleton
              fields={8}
              titleWidth='w-28'
            />
          </>
        )}
      </PageContent>
    </StandardPage>
  )
}
