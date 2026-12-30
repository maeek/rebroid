'use client'

import { useState } from 'react'
import { IconPlus } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useValueChange } from '@/hooks/use-value-change'
import { pagePath } from '@/shared/navigation/path'
import { CompactPageHeader } from '@/shared/ui/page/page-header'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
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
          <Button
            asChild
            size='sm'
          >
            <Link href={pagePath('/admin/security/groups/new')}>
              <IconPlus
                aria-hidden
                className='size-4'
              />
              {t('newGroup')}
            </Link>
          </Button>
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
