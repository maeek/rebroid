'use client'

import { usePathname } from 'next/navigation'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { BadgesSkeleton, BreadcrumbSkeleton, FieldsPanelSkeleton, SettingsSkeleton } from '../loading/vm-skeletons'

/** A host's page before its read: the heading, then the overview's panels or the connection settings. */
export const HostPageLoading = () => {
  const settings = usePathname().endsWith('/settings')
  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page={settings ? '/admin/virtual-machines/hosts/[hostId]/settings' : '/admin/virtual-machines/hosts/[hostId]'}
        resource={<BreadcrumbSkeleton />}
        title={<PageTitleSkeleton />}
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
