import { getTranslations } from 'next-intl/server'
import { pagePath } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
import { AccountSessionsSection } from '../../../security/ui/account-sessions-section'
import { UserEditPage } from '../../user-edit-page'
import { getUserDetailPageData } from './page-data.server'

type UserDetailPageEntryProps = {
  params: Promise<{ id: string }>
}

export default async function UserDetailPageEntry({ params }: UserDetailPageEntryProps) {
  const { id } = await params
  const t = await getTranslations('settingsUsers')
  const { user, groups, sessions } = await getUserDetailPageData(id)

  if (!user) {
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
    <UserEditPage
      user={user}
      groups={groups}
    >
      {sessions ? (
        <AccountSessionsSection
          userId={id}
          sessions={sessions}
        />
      ) : null}
    </UserEditPage>
  )
}
