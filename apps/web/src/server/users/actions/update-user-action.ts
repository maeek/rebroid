'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { userService } from '@/server/auth/user'
import { accountIdSchema, parseActionInput, userEditorInputSchema } from '@/server/auth/user-action-inputs'
import { requireAdminUser, revalidateUsersPage } from '../shared'
import type { UserEditorInput } from '@/shared/contracts/auth-user'

export const updateUserAction = async (id: string, input: UserEditorInput) =>
  runSafeAction(
    async requestId => {
      const admin = await requireAdminUser()
      const userId = parseActionInput(accountIdSchema, id)
      const changes = parseActionInput(userEditorInputSchema, input)
      const { value: user, viewerRevocation } = await userService.updateUser(userId, changes, {
        identity: admin.identity,
        requestId
      })
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'user',
        action: 'user.update',
        resourceType: 'user',
        resourceId: user.id,
        resourceLabel: user.name || user.username,
        details: { viewerRevocation }
      })
      revalidateUsersPage()
      return user
    },
    { fallbackMessage: 'Could not update user.', logLabel: 'updateUserAction failed' }
  )
