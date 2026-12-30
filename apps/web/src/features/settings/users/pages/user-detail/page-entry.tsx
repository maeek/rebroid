import type { ReactNode } from 'react'
import { getTranslations } from 'next-intl/server'
import { pagePath } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
import { getUserDetailPageData } from './page-data.server'
import { UserPageFrame } from './page-frame'

/** The frame of a user's page: one read for every section, which shows itself at once. */
export const UserDetailPageEntry = async ({ id, children }: { id: string; children: ReactNode }) => {
  const { user, ...data } = await getUserDetailPageData(id)

  if (!user) {
    const t = await getTranslations('settingsUsers')
    return (
      <StandardPage className='gap-2'>
        <PageHeader page='/admin/security/users/[id]' />
        <PageContent>
          <StateView
            scope='page'
            kind='not-found'
            title={t('notFound.userTitle')}
            description={t('notFound.userDescription')}
            actions={[
              {
                label: t('notFound.userBack'),
                href: pagePath('/admin/security/users')
              }
            ]}
          />
        </PageContent>
      </StandardPage>
    )
  }

  return (
    <UserPageFrame
      id={id}
      data={{ user, ...data }}
    >
      {children}
    </UserPageFrame>
  )
}
