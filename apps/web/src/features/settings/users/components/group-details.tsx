'use client'

import { useTranslations } from 'next-intl'
import { useFormatters } from '@/lib/use-formatters'
import { pagePath } from '@/shared/navigation/path'
import { administratorsGroupId } from '@/shared/permissions/effective-access'
import {
  DataGridDetailsFact,
  DataGridDetailsFacts,
  DataGridDetailsFailed,
  DataGridDetailsItem,
  DataGridDetailsList,
  DataGridDetailsLoading,
  DataGridDetailsSection
} from '@/shared/ui/data-grid/data-grid-details'
import { useDetailsRead } from '@/shared/ui/data-grid/use-details-read'
import { ResourceLink } from '@/shared/ui/resource-link'
import { AccessDetails } from './access-details'
import type { GroupMember } from '@/shared/contracts/account-glance'
import type { UserGroup } from '@/shared/contracts/auth-user'

/** What a group grants in words, and who is in it. */
export const GroupDetails = ({ group, memberCount }: { group: UserGroup; memberCount: number }) => {
  const t = useTranslations('settingsUsers')
  const formatters = useFormatters()
  const { data: members, failed } = useDetailsRead<GroupMember[]>(
    memberCount > 0 ? `/api/bff/groups/${encodeURIComponent(group.id)}/members` : null,
    String(memberCount)
  )
  return (
    <>
      <AccessDetails
        administrator={group.id === administratorsGroupId}
        permissions={group.permissions}
        quotas={group.quotas}
      />
      <DataGridDetailsSection title={t('groupList.rowDetails.about')}>
        <DataGridDetailsFacts>
          <DataGridDetailsFact label={t('groupList.rowDetails.created')}>
            {formatters.dateTime(group.createdAt)}
          </DataGridDetailsFact>
          <DataGridDetailsFact label={t('groupList.rowDetails.updated')}>
            {formatters.dateTime(group.updatedAt)}
          </DataGridDetailsFact>
        </DataGridDetailsFacts>
      </DataGridDetailsSection>
      <DataGridDetailsSection title={t('groupList.members')}>
        {memberCount === 0 ? <p className='text-sm text-foreground-muted'>{t('group.members', { count: 0 })}</p> : null}
        {memberCount === 0 || members || failed ? null : <DataGridDetailsLoading rows={Math.min(memberCount, 5)} />}
        {failed ? <DataGridDetailsFailed /> : null}
        {members?.length ? (
          // The page of a group does not name its members, so all of them are here.
          <DataGridDetailsList
            items={members}
            max={members.length}
          >
            {member => (
              <DataGridDetailsItem
                key={member.id}
                detail={member.name && member.name !== member.username ? member.username : undefined}
                aside={member.disabled ? t('userList.status.disabled') : undefined}
              >
                <ResourceLink href={pagePath('/admin/security/users/[id]', { id: member.id })}>
                  {member.name || member.username}
                </ResourceLink>
              </DataGridDetailsItem>
            )}
          </DataGridDetailsList>
        ) : null}
      </DataGridDetailsSection>
    </>
  )
}
