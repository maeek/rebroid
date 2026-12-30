import { UsersSettings } from '../../users-settings'
import { getUsersListPageData } from './page-data.server'

export default async function UsersListPageEntry() {
  const { users, groups, newUserPolicy, currentUserId } = await getUsersListPageData()

  return (
    <UsersSettings
      initialUsers={users}
      initialGroups={groups}
      newUserPolicy={newUserPolicy}
      currentUserId={currentUserId}
    />
  )
}
