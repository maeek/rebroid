'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { pagePath } from '@/shared/navigation/path'
import { isBuiltInGroup } from '@/shared/permissions/effective-access'
import { MachineActionsMenu } from '@/shared/ui/machine-actions/machine-action-menus'
import { PageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTitleSkeleton } from '@/shared/ui/page/page-title-skeleton'
import { ResourceNavigation } from '@/shared/ui/resource-navigation'
import { ResourceTile } from '@/shared/ui/resource-tile/resource-tile'
import { useGroupActions } from '../../components/use-group-actions'
import { GroupDetailsSection } from './ui/details-section'
import { GroupPermissionsSection } from './ui/permissions-section'
import type { UserGroup } from '@/shared/contracts/auth-user'

export type GroupView = 'overview' | 'permissions'

const groupPage = '/admin/security/groups/[id]'
const viewPages = {
  overview: groupPage,
  permissions: `${groupPage}/permissions`
} as const satisfies Record<GroupView, string>

export const GroupPageClient = ({
  id,
  view,
  data
}: {
  id?: string
  view: GroupView
  /** Missing before the server has answered. */
  data?: { group: UserGroup; memberCount: number }
}) => {
  const t = useTranslations('settingsUsers.group')
  const router = useRouter()
  const actions = useGroupActions({ onDeleted: () => router.replace(pagePath('/admin/security/groups')) })
  const group = data?.group

  return (
    <StandardPage className='gap-2'>
      <PageHeader
        page={viewPages[view]}
        resource={group?.name}
        title={group?.name ?? <PageTitleSkeleton />}
        leading={
          <ResourceTile
            type='group'
            size='page'
          />
        }
        badges={
          data ? (
            <>
              {isBuiltInGroup(data.group.id) ? <Badge variant='neutral'>{t('builtIn')}</Badge> : null}
              <span>{t('members', { count: data.memberCount })}</span>
            </>
          ) : (
            <Skeleton className='h-4 w-20' />
          )
        }
        actions={
          group ? (
            <MachineActionsMenu
              name={group.name}
              groups={actions.groupsFor(group)}
            />
          ) : undefined
        }
      />
      <PageContent>
        {id ? (
          <ResourceNavigation
            label={t('sections')}
            items={(['overview', 'permissions'] as const).map(item => ({
              id: item,
              label: t(`views.${item}`),
              href: pagePath(viewPages[item], { id }),
              current: view === item
            }))}
          />
        ) : null}
        {view === 'overview' ? (
          <GroupDetailsSection
            key={group ? 'read' : 'loading'}
            group={group}
            actions={actions}
          />
        ) : (
          <GroupPermissionsSection
            key={group ? 'read' : 'loading'}
            group={group}
            memberCount={data?.memberCount ?? 0}
          />
        )}
      </PageContent>
      {actions.dialogs}
    </StandardPage>
  )
}
