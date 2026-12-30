'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { userService } from '@/server/auth/user'
import { requireAdminUser } from '../shared'

/** Every group, for a page that needs them only once someone asks. */
export const readUserGroupsAction = async () =>
  runSafeAction(
    async () => {
      await requireAdminUser()
      return userService.listGroups()
    },
    { fallbackMessage: 'Could not read the groups.', logLabel: 'readUserGroupsAction failed' }
  )
