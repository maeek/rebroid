import { requireAdmin } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { countGroupMembers } from '@/server/persistence/users-repository'

export const getGroupsListPageData = async () => {
  await requireAdmin()
  return { groups: await userService.listGroups(), memberCounts: countGroupMembers() }
}
