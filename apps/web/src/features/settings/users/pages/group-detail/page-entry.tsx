import type { ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'
import { pagePath } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
import { getGroupDetailPageData } from './page-data.server'
import { GroupPageFrame } from './page-frame'

/** The frame of a group's page: one read for every section, which shows itself at once. */
export const GroupDetailPageEntry = async ({ id, children }: { id: string; children: ReactNode }) => {
  const { group, memberCount } = await getGroupDetailPageData(id)

  if (!group) {
    const t = await getTranslations('settingsUsers')
    return (
      <StandardPage className='gap-2'>
        <PageHeader page='/admin/security/groups/[id]' />
        <PageContent>
          <StateView
            scope='page'
            kind='not-found'
            title={t('notFound.groupTitle')}
            description={t('notFound.groupDescription')}
            actions={[
              {
                label: t('notFound.groupBack'),
                href: pagePath('/admin/security/groups')
              }
            ]}
          />
        </PageContent>
      </StandardPage>
    )
  }

  return (
    <GroupPageFrame
      id={id}
      data={{ group, memberCount }}
    >
      {children}
    </GroupPageFrame>
  )
}
