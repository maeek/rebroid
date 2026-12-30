import { getTranslations } from 'next-intl/server'
import { pagePath } from '@/shared/navigation/path'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { StateView } from '@/shared/ui/state-view'
import { GroupEditPage } from '../../group-edit-page'
import { getGroupDetailPageData } from './page-data.server'

type GroupDetailPageEntryProps = {
  params: Promise<{ id: string }>
}

export default async function GroupDetailPageEntry({ params }: GroupDetailPageEntryProps) {
  const { id } = await params
  const t = await getTranslations('settingsUsers')
  const { group, memberCount } = await getGroupDetailPageData(id)

  if (!group) {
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
    <GroupEditPage
      group={group}
      memberCount={memberCount}
    />
  )
}
