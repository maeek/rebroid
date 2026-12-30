import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/server/audit/events'
import { permissionChanges } from '@/server/audit/permission-changes'
import { auditFiltersFromSearchParams, auditSortFromSearchParams } from '@/server/audit/query'
import { assertPlatformAdmin } from '@/server/auth/permission-errors'
import { userService } from '@/server/auth/user'
import { groupPermissionsSchema, groupQuotaSchema } from '@/server/auth/user-model'
import { readUsersFile, type DirectoryMutation } from '@/server/auth/user-store'
import { PublicActionError } from '@/server/errors/public-action-error'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { readGroupById } from '@/server/persistence/users-repository'
import { accentColorPresets } from '@/shared/model/theme/accent-color'
import { scopedMethod, resource } from './operation'
import type { authenticateApiToken } from '@/server/auth/api-tokens'

type DirectoryContext = { actor: ReturnType<typeof authenticateApiToken>; requestId: string }
const userFields = z.strictObject({
  username: z.string().trim().min(1).max(120),
  name: z.string().trim().max(200).optional(),
  password: z.string().min(1).max(128).meta({
    writeOnly: true,
    description: 'Resetting an administrator password also requires users:manage-admins.'
  }),
  groupIds: z
    .array(z.string().min(1).max(120))
    .max(256)
    .optional()
    .describe('Granting or removing Administrators membership also requires users:manage-admins.'),
  disabled: z
    .boolean()
    .optional()
    .describe('Enabling or disabling an administrator also requires users:manage-admins.'),
  accentColor: z.enum(accentColorPresets.map(item => item.id)).optional(),
  // Public API request bodies are capped at 256 KiB by the edge and the route, so the avatar must fit.
  avatarDataUrl: z
    .string()
    .max(240_000)
    .nullable()
    .optional()
    .describe('Image data URL. The whole request body is limited to 256 KiB.')
})
const groupFields = z.strictObject({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(2000).optional(),
  permissions: groupPermissionsSchema.optional(),
  quotas: groupQuotaSchema.strict().optional()
})
const userView = z.object({
  id: z.string(),
  username: z.string(),
  name: z.string(),
  groupIds: z.array(z.string()),
  disabled: z.boolean(),
  passwordChangeRequired: z.boolean(),
  mfaEnabled: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string()
})
const groupView = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  permissions: groupPermissionsSchema,
  quotas: groupQuotaSchema,
  createdAt: z.string(),
  updatedAt: z.string()
})
const auditView = z.object({
  id: z.number(),
  actorUserId: z.string().nullable(),
  actorLabel: z.string(),
  action: z.string(),
  category: z.string(),
  resourceType: z.string().nullable(),
  resourceId: z.string().nullable(),
  resourceLabel: z.string().nullable(),
  outcome: z.enum(['success', 'failure']),
  createdAt: z.string()
})
const requireDirectoryAdmin = ({ actor }: DirectoryContext) => assertPlatformAdmin(actor)
const mutationActor = (ctx: DirectoryContext, scope: 'groups:write' | 'users:write'): DirectoryMutation => {
  requireDirectoryAdmin(ctx)
  return {
    apiToken: { ownerUserId: ctx.actor.ownerUserId, tokenId: ctx.actor.tokenId, scope },
    requestId: ctx.requestId
  }
}
const missing = (name: string) => new PublicActionError(`${name} not found.`, { code: 'not_found', status: 404 })

const auditChange = (
  ctx: DirectoryContext,
  category: 'user' | 'group',
  action: 'create' | 'update' | 'delete',
  resourceId: string,
  viewerRevocation?: 'complete' | 'pending',
  permissions?: ReturnType<typeof permissionChanges>
) => {
  recordAuditEvent({
    actorUserId: ctx.actor.ownerUserId,
    category,
    action: `${category}.${action}`,
    resourceType: category,
    resourceId,
    details: { apiAccessId: ctx.actor.tokenId, requestId: ctx.requestId, permissions, viewerRevocation }
  })
}

const revocationState = z.enum(['complete', 'pending'])
const userChange = z.object({ user: userView, viewerRevocation: revocationState })
const groupChange = z.object({ group: groupView, viewerRevocation: revocationState })
const auditPage = z.object({ events: z.array(auditView), total: z.number(), page: z.number(), pageSize: z.number() })

const users = resource('users:read', 'users:write')
const groups = resource('groups:read', 'groups:write')
const auditRead = scopedMethod('GET', 'audit:read')

export const directoryOperations = [
  users.get('/users', 'List users', { response: z.array(userView) }, async ctx => {
    requireDirectoryAdmin(ctx)
    const file = await readUsersFile()
    return file.users.map(user => ({ ...user, mfaEnabled: Boolean(user.mfaSecretEncrypted) }))
  }),
  users.get('/users/{id}', 'Read a user', { response: userView }, async ctx => {
    requireDirectoryAdmin(ctx)
    const user = await userService.getUserById(ctx.params.id)
    if (!user) throw missing('User')
    return user
  }),
  users.post('/users', 'Create a user', { body: userFields, response: userView, status: 201 }, async (ctx, input) => {
    const user = await userService.createUser(input, mutationActor(ctx, 'users:write'))
    auditChange(ctx, 'user', 'create', user.id)
    return user
  }),
  users.patch(
    '/users/{id}',
    'Update a user',
    { body: userFields.partial(), response: userChange },
    async (ctx, input) => {
      const { value, viewerRevocation } = await userService.updateUser(
        ctx.params.id,
        input,
        mutationActor(ctx, 'users:write')
      )
      auditChange(ctx, 'user', 'update', value.id, viewerRevocation)
      return { user: value, viewerRevocation }
    }
  ),
  users.delete(
    '/users/{id}',
    'Delete a user (administrators also require users:manage-admins)',
    { response: userChange },
    async ctx => {
      const { value, viewerRevocation } = await userService.deleteUser(ctx.params.id, mutationActor(ctx, 'users:write'))
      auditChange(ctx, 'user', 'delete', value.id, viewerRevocation)
      return { user: value, viewerRevocation }
    }
  ),
  groups.get('/groups', 'List groups', { response: z.array(groupView) }, async ctx => {
    requireDirectoryAdmin(ctx)
    return userService.listGroups()
  }),
  groups.get('/groups/{id}', 'Read a group', { response: groupView }, ctx => {
    requireDirectoryAdmin(ctx)
    const group = readGroupById(ctx.params.id)
    if (!group) throw missing('Group')
    return group
  }),
  groups.post(
    '/groups',
    'Create a group',
    { body: groupFields, response: groupView, status: 201 },
    async (ctx, input) => {
      const group = await userService.createGroup(input, mutationActor(ctx, 'groups:write'))
      auditChange(ctx, 'group', 'create', group.id, undefined, permissionChanges({}, group.permissions))
      return group
    }
  ),
  groups.patch(
    '/groups/{id}',
    'Update a group',
    { body: groupFields.partial(), response: groupChange },
    async (ctx, input) => {
      const { value, previousPermissions, viewerRevocation } = await userService.updateGroup(
        ctx.params.id,
        input,
        mutationActor(ctx, 'groups:write')
      )
      auditChange(
        ctx,
        'group',
        'update',
        value.id,
        viewerRevocation,
        permissionChanges(previousPermissions, value.permissions)
      )
      return { group: value, viewerRevocation }
    }
  ),
  groups.delete('/groups/{id}', 'Delete a group', { response: groupChange }, async ctx => {
    const { value, viewerRevocation } = await userService.deleteGroup(ctx.params.id, mutationActor(ctx, 'groups:write'))
    auditChange(ctx, 'group', 'delete', value.id, viewerRevocation)
    return { group: value, viewerRevocation }
  }),
  auditRead('/audit-events', 'List audit events', { response: auditPage }, ctx => {
    requireDirectoryAdmin(ctx)
    const query = Object.fromEntries(ctx.url.searchParams)
    return listAuditEvents(auditFiltersFromSearchParams(query), {
      page: Number(query.page) || 1,
      pageSize: Number(query.pageSize) || 50,
      sorting: auditSortFromSearchParams(query)
    })
  })
]
