import { getTranslations } from 'next-intl/server'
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
  const { group } = await getGroupDetailPageData(id)

  if (!group) {
    return (
      <StandardPage className='gap-2'>
        <PageHeader
          section={{ label: t('page.section') }}
          trail={[{ label: t('page.groups'), href: '/security/groups' }]}
          title={t('page.group')}
        />
        <PageContent>
          <StateView
            scope='page'
            kind='not-found'
            title={t('notFound.groupTitle')}
            description={t('notFound.groupDescription')}
            actions={[
              {
                label: t('notFound.groupBack'),
                href: '/security/groups'
              }
            ]}
          />
        </PageContent>
      </StandardPage>
    )
  }

  return <GroupEditPage group={group} />
}
