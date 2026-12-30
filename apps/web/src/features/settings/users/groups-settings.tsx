'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useValueChange } from '@/hooks/use-value-change'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { CreateGroupDialog } from './components/create-group-dialog'
import { GroupsSection } from './components/groups-section'
import type { UserGroup } from '@/shared/contracts/auth-user'

export const GroupsSettings = ({
  initialGroups,
  memberCounts,
  loading = false
}: {
  initialGroups: UserGroup[]
  /** By group id. A group without members is left out. */
  memberCounts: Readonly<Record<string, number>>
  loading?: boolean
}) => {
  const t = useTranslations('settingsUsers.page')
  const [groups, setGroups] = useState(initialGroups)
  useValueChange([initialGroups], () => setGroups(initialGroups))

  return (
    <StandardPage
      gridToolbar
      className='gap-2'
    >
      <CompactPageHeader
        page='/admin/security/groups'
        description={t('groupsDescription')}
        actions={
          <CreateGroupDialog
            disabled={loading}
            onCreated={group =>
              setGroups(current =>
                current.some(item => item.id === group.id)
                  ? current.map(item => (item.id === group.id ? group : item))
                  : [...current, group]
              )
            }
          />
        }
      />
      <PageContent>
        <GroupsSection
          loading={loading}
          groups={groups}
          memberCounts={memberCounts}
          onGroupsDeleted={groupIds => setGroups(current => current.filter(group => !groupIds.has(group.id)))}
        />
      </PageContent>
    </StandardPage>
  )
}
