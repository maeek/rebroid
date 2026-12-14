'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { userService } from '@/server/auth/user'
import { createUserInputSchema, parseActionInput } from '@/server/auth/user-action-inputs'
import { requireAdminUser, revalidateUsersPage } from '../shared'
import type { UserEditorInput } from '@/shared/contracts/auth-user'

export const createUserAction = async (input: UserEditorInput & { username: string; password: string }) =>
  runSafeAction(
    async requestId => {
      const admin = await requireAdminUser()
      const user = await userService.createUser(parseActionInput(createUserInputSchema, input), {
        identity: admin.identity,
        requestId
      })
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'user',
        action: 'user.create',
        resourceType: 'user',
        resourceId: user.id,
        resourceLabel: user.name || user.username,
        details: { username: user.username }
      })
      revalidateUsersPage()
      return user
    },
    { fallbackMessage: 'Could not create user.', logLabel: 'createUserAction failed' }
  )
