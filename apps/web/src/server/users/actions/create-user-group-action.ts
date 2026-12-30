'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { permissionChanges } from '@/server/audit/permission-changes'
import { userService } from '@/server/auth/user'
import { createGroupInputSchema, parseActionInput } from '@/server/auth/user-action-inputs'
import { requireAdminUser, revalidateUsersPage } from '../shared'
import type { CreateUserGroupInput } from '@/shared/contracts/auth-user'

export const createUserGroupAction = async (input: CreateUserGroupInput) =>
  runSafeAction(
    async requestId => {
      const admin = await requireAdminUser()
      const group = await userService.createGroup(parseActionInput(createGroupInputSchema, input), {
        identity: admin.identity,
        requestId
      })
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'group',
        action: 'group.create',
        resourceType: 'group',
        resourceId: group.id,
        resourceLabel: group.name,
        details: { name: group.name, permissions: permissionChanges({}, group.permissions) }
      })
      revalidateUsersPage()
      return group
    },
    { fallbackMessage: 'Could not create group.', logLabel: 'createUserGroupAction failed' }
  )
