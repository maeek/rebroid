'use server'

import { runSafeAction } from '@/server/actions/safe-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { permissionChanges } from '@/server/audit/permission-changes'
import { userService } from '@/server/auth/user'
import { accountIdSchema, parseActionInput, updateGroupInputSchema } from '@/server/auth/user-action-inputs'
import { requireAdminUser, revalidateUsersPage } from '../shared'
import type { UserGroup } from '@/shared/contracts/auth-user'
import type { ResourceQuota } from '@/shared/permissions/permissions'

export const updateUserGroupAction = async (
  id: string,
  input: Partial<Omit<UserGroup, 'id' | 'createdAt' | 'updatedAt' | 'quotas'>> & {
    quotas?: Partial<ResourceQuota>
  }
) => {
  return runSafeAction(
    async requestId => {
      const admin = await requireAdminUser()
      const groupId = parseActionInput(accountIdSchema, id)
      const changes = parseActionInput(updateGroupInputSchema, input)
      const {
        value: group,
        previousPermissions,
        viewerRevocation
      } = await userService.updateGroup(groupId, changes, { identity: admin.identity, requestId })
      recordAuditEvent({
        actorUserId: admin.id,
        actorLabel: auditActorLabel(admin),
        category: 'group',
        action: 'group.update',
        resourceType: 'group',
        resourceId: group.id,
        resourceLabel: group.name,
        details: {
          name: group.name,
          permissions: permissionChanges(previousPermissions, group.permissions),
          viewerRevocation
        }
      })
      revalidateUsersPage()
      return group
    },
    { fallbackMessage: 'Could not update group.', logLabel: 'updateUserGroupAction failed' }
  )
}
