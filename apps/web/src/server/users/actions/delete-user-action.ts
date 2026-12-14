'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { userService } from '@/server/auth/user'
import { accountIdSchema, parseActionInput } from '@/server/auth/user-action-inputs'
import { requireAdminUser, revalidateUsersPage } from '../shared'

export const deleteUserAction = async (id: string) =>
  runSafeAction(
    async requestId => {
      const admin = await requireAdminUser()
      const userId = parseActionInput(accountIdSchema, id)
      const { value: user, viewerRevocation } = await userService.deleteUser(userId, {
        identity: admin.identity,
        requestId
      })
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'user',
        action: 'user.delete',
        resourceType: 'user',
        resourceId: user.id,
        resourceLabel: user.name || user.username,
        details: { username: user.username, viewerRevocation }
      })
      revalidateUsersPage()
      return user
    },
    { fallbackMessage: 'Could not delete user.', logLabel: 'deleteUserAction failed' }
  )
