import { requireAdmin } from '@/server/auth/authorization'
import { userService } from '@/server/auth/user'
import { listActiveAccountSessions } from '@/server/persistence/account-sessions-repository'
import { getWebSettings } from '@/server/web-settings/store'

export const getUserDetailPageData = async (id: string) => {
  const admin = await requireAdmin()
  const [user, groups, { passwordMinimumLength }] = await Promise.all([
    userService.getUserById(id),
    userService.listGroups(),
    getWebSettings()
  ])

  return {
    user,
    groups,
    passwordMinimumLength,
    currentUserId: admin.id,
    sessions: user && id !== admin.id ? listActiveAccountSessions(id) : undefined
  }
}
