'use client'

import { GroupsSettings } from './groups-settings'
import { UsersSettings } from './users-settings'

export const UsersPageSkeleton = () => (
  <UsersSettings
    initialUsers={[]}
    initialGroups={[]}
    newUserPolicy={{
      passwordMinimumLength: 12,
      defaultGroupIds: ['users'],
      passwordChangeRequired: true,
      defaultLocale: 'en'
    }}
    loading
  />
)

export const GroupsPageSkeleton = () => (
  <GroupsSettings
    initialGroups={[]}
    memberCounts={{}}
    loading
  />
)
