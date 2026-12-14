'use server'

import { z } from 'zod'
import { runSafeAction, toActionError } from '@/server/actions/safe-action'
import { auditActorLabel } from '@/server/audit/actor-label'
import { recordAuditEvent } from '@/server/audit/events'
import { userService } from '@/server/auth/user'
import { accountIdListSchema, parseActionInput } from '@/server/auth/user-action-inputs'
import { actionError, actionOk } from '@/shared/actions/action-result'
import { requireAdminUser, revalidateUsersPage } from '../shared'
import type { BulkItemResult } from '@/server/auth/user-store'
import type { ActionResult } from '@/shared/actions/action-result'
import type { PublicUser, UserGroup } from '@/shared/contracts/auth-user'

type Admin = Awaited<ReturnType<typeof requireAdminUser>>

/** One result per requested id, in request order, so the browser can report partial failures. */
const toItemResults = <Value>(
  results: readonly BulkItemResult<Value>[],
  requestId: string,
  fallbackMessage: string
): ActionResult<Value>[] =>
  results.map(result =>
    result.ok
      ? actionOk(result.value, requestId)
      : actionError(toActionError(result.error, requestId, fallbackMessage), requestId)
  )

const auditActor = (admin: Admin) => ({
  actorUserId: admin.id,
  actorLabel: auditActorLabel(admin)
})

const disabledInputSchema = z.object({ ids: accountIdListSchema, disabled: z.boolean() })

const parseIds = (ids: unknown) => parseActionInput(accountIdListSchema, ids, 'Select between 1 and 500 items.')

export const deleteUsersAction = async (ids: string[]) =>
  runSafeAction(
    async requestId => {
      const admin = await requireAdminUser()
      const targets = parseIds(ids)
      const { value: results, viewerRevocation } = await userService.deleteUsers(targets, {
        identity: admin.identity,
        requestId
      })
      for (const result of results) {
        if (!result.ok) continue
        const user: PublicUser = result.value
        recordAuditEvent({
          ...auditActor(admin),
          category: 'user',
          action: 'user.delete',
          resourceType: 'user',
          resourceId: user.id,
          resourceLabel: user.name || user.username,
          details: { username: user.username, viewerRevocation }
        })
      }
      revalidateUsersPage()
      return toItemResults(results, requestId, 'Could not delete user.')
    },
    { fallbackMessage: 'Could not delete users.', logLabel: 'deleteUsersAction failed' }
  )

export const setUsersDisabledAction = async (ids: string[], disabled: boolean) =>
  runSafeAction(
    async requestId => {
      const admin = await requireAdminUser()
      const input = parseActionInput(disabledInputSchema, { ids, disabled }, 'Select between 1 and 500 users.')
      const { value: results, viewerRevocation } = await userService.setUsersDisabled(input.ids, input.disabled, {
        identity: admin.identity,
        requestId
      })
      for (const result of results) {
        if (!result.ok) continue
        const user: PublicUser = result.value
        recordAuditEvent({
          ...auditActor(admin),
          category: 'user',
          action: input.disabled ? 'user.disable' : 'user.enable',
          resourceType: 'user',
          resourceId: user.id,
          resourceLabel: user.name || user.username,
          details: { viewerRevocation }
        })
      }
      revalidateUsersPage()
      return toItemResults(results, requestId, 'Could not update user.')
    },
    { fallbackMessage: 'Could not update users.', logLabel: 'setUsersDisabledAction failed' }
  )

export const deleteUserGroupsAction = async (ids: string[]) =>
  runSafeAction(
    async requestId => {
      const admin = await requireAdminUser()
      const targets = parseIds(ids)
      const { value: results, viewerRevocation } = await userService.deleteGroups(targets, {
        identity: admin.identity,
        requestId
      })
      for (const result of results) {
        if (!result.ok) continue
        const group: UserGroup = result.value
        recordAuditEvent({
          ...auditActor(admin),
          category: 'group',
          action: 'group.delete',
          resourceType: 'group',
          resourceId: group.id,
          resourceLabel: group.name,
          details: { name: group.name, viewerRevocation }
        })
      }
      revalidateUsersPage()
      return toItemResults(results, requestId, 'Could not delete group.')
    },
    { fallbackMessage: 'Could not delete groups.', logLabel: 'deleteUserGroupsAction failed' }
  )
