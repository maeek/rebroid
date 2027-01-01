import { randomBytes } from 'node:crypto'
import 'server-only'
import { z } from 'zod'
import { recordAuditEvent } from '@/server/audit/events'
import { permissionChanges } from '@/server/audit/permission-changes'
import { auditFiltersFromSearchParams, auditSortFromSearchParams } from '@/server/audit/query'
import { requireToken } from '@/server/auth/operation-actor'
import { assertPlatformAdmin } from '@/server/auth/permission-errors'
import { userService } from '@/server/auth/user'
import { groupPermissionsSchema, groupQuotaSchema } from '@/server/auth/user-model'
import { readUsersFile, type DirectoryMutation } from '@/server/auth/user-store'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteQuery } from '@/server/http/route-input'
import { isAssistant } from '@/server/orchestrator/automations/assistant-rules'
import { listAuditEvents } from '@/server/persistence/audit-repository'
import { readGroupById } from '@/server/persistence/users-repository'
import { passwordMinimumLengthLimits } from '@/shared/model/settings/password-minimum-length'
import { accentColorPresets } from '@/shared/model/theme/accent-color'
import { hasText, searchFilter } from './list-page'
import { scopedMethod, resource } from './operation'
import type { OperationContext } from './operation'

type DirectoryContext = Pick<OperationContext, 'actor' | 'requestId'>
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
  const { requestId, actor } = ctx
  const { ownerUserId, tokenId, assistant, workflow } = actor
  if (workflow) return { workflow: { ownerUserId, tokenId, scope, assistant }, requestId }
  return { apiToken: { ownerUserId, tokenId: requireToken(actor).tokenId, scope }, requestId }
}
/** As long as a policy can ask for, and told to nobody. */
const unknownPassword = () =>
  randomBytes(passwordMinimumLengthLimits.max).toString('base64url').slice(0, passwordMinimumLengthLimits.max)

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

const auditDate = z
  .string()
  .max(40)
  .refine(text => !Number.isNaN(Date.parse(text)))
  .optional()
const auditText = z.string().max(200).optional()
const auditQuery = z.object({
  search: auditText.describe('Text in the action, the account or the resource.'),
  actor: auditText.describe('The id of the account that acted.'),
  category: auditText.describe('Such as user, settings, docker or virtual_machine.'),
  action: auditText.describe('Such as user.create.'),
  resourceType: auditText,
  resourceId: auditText,
  outcome: z.enum(['success', 'failure']).optional(),
  from: auditDate.describe('The first day or moment, such as 2026-12-24 or 2026-12-24T08:00:00Z.'),
  to: auditDate.describe('The last day or moment. A day counts in full.'),
  sort: auditText.describe(
    'Up to three of createdAt, actorLabel, action, category, outcome and resourceLabel, each with :asc or :desc and separated by commas. The newest come first without it.'
  ),
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().default(50).describe('At most 100.')
})
const auditPage = z.object({ events: z.array(auditView), total: z.number(), page: z.number(), pageSize: z.number() })

const usersQuery = z.object({
  search: searchFilter('Part of the name or the user name.'),
  groupId: z.string().max(120).optional().describe('Only the members of this group.')
})

const users = resource('users:read', 'users:write')
const groups = resource('groups:read', 'groups:write')
const auditRead = scopedMethod('GET', 'audit:read')

export const directoryOperations = [
  users.get(
    '/users',
    'List users',
    {
      assistant: { rule: 'admin.read', name: 'user.list', short: ['id', 'username', 'name', 'disabled', 'groupIds'] },
      query: usersQuery,
      response: z.array(userView)
    },
    async ctx => {
      requireDirectoryAdmin(ctx)
      const { search, groupId } = parseRouteQuery(ctx.url, usersQuery, 'Invalid user filter.')
      const file = await readUsersFile()
      const found = file.users.filter(
        ({ name, username, groupIds }) => hasText(search, name, username) && (!groupId || groupIds.includes(groupId))
      )
      return found.map(user => ({ ...user, mfaEnabled: Boolean(user.mfaSecretEncrypted) }))
    }
  ),
  users.get(
    '/users/{id}',
    'Read a user',
    {
      assistant: {
        rule: 'admin.read',
        name: 'user.get',
        short: ['username', 'name', 'disabled', 'groupIds', 'passwordChangeRequired', 'mfaEnabled']
      },
      response: userView
    },
    async ctx => {
      requireDirectoryAdmin(ctx)
      const user = await userService.getUserById(ctx.params.id)
      if (!user) throw missing('User')
      return user
    }
  ),
  users.post(
    '/users',
    'Create a user',
    {
      assistant: {
        rule: 'admin.users',
        name: 'user.create',
        workflow: {
          onlyInRun: true,
          done: 'at-once',
          creates: { output: 'user', undo: { uses: 'rebroid.user.delete', field: 'user', with: {} } }
        },
        description:
          'Assistants cannot create administrators. Leave the password out: an administrator sets one in the console before anybody can sign in'
      },
      description: 'Without a password nobody can sign in until an administrator sets one.',
      body: userFields.partial({ password: true }),
      response: userView,
      status: 201
    },
    async (ctx, input) => {
      // Whoever knows the password has the account, and with it tokens that the rules for assistants do not hold.
      if (isAssistant(ctx.actor) && input.password !== undefined)
        throw new PublicActionError('AI assistants cannot choose passwords. Leave the password out.', {
          code: 'forbidden',
          status: 403
        })
      const user = await userService.createUser(
        { ...input, password: input.password ?? unknownPassword() },
        mutationActor(ctx, 'users:write')
      )
      auditChange(ctx, 'user', 'create', user.id)
      return user
    }
  ),
  users.patch(
    '/users/{id}',
    'Update a user',
    {
      assistant: {
        rule: 'admin.users',
        name: 'user.update',
        workflow: { onlyInRun: true },
        description:
          'Assistants cannot set a password here, make an account an administrator or change an administrator'
      },
      body: userFields.partial(),
      response: userChange
    },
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
    {
      assistant: {
        rule: 'admin.delete',
        name: 'user.delete',
        workflow: { onlyInRun: true },
        losesData: true,
        description: 'Assistants cannot delete an administrator'
      },
      response: userChange
    },
    async ctx => {
      const { value, viewerRevocation } = await userService.deleteUser(ctx.params.id, mutationActor(ctx, 'users:write'))
      auditChange(ctx, 'user', 'delete', value.id, viewerRevocation)
      return { user: value, viewerRevocation }
    }
  ),
  groups.get(
    '/groups',
    'List groups',
    {
      assistant: { rule: 'admin.read', name: 'group.list', short: ['id', 'name', 'description'] },
      response: z.array(groupView)
    },
    async ctx => {
      requireDirectoryAdmin(ctx)
      return userService.listGroups()
    }
  ),
  groups.get(
    '/groups/{id}',
    'Read a group',
    {
      assistant: { rule: 'admin.read', name: 'group.get', short: ['name', 'description', 'permissions', 'quotas'] },
      response: groupView
    },
    ctx => {
      requireDirectoryAdmin(ctx)
      const group = readGroupById(ctx.params.id)
      if (!group) throw missing('Group')
      return group
    }
  ),
  groups.post(
    '/groups',
    'Create a group',
    {
      assistant: {
        rule: 'admin.users',
        name: 'group.create',
        workflow: {
          onlyInRun: true,
          done: 'at-once',
          creates: { output: 'group', undo: { uses: 'rebroid.group.delete', field: 'group', with: {} } }
        }
      },
      body: groupFields,
      response: groupView,
      status: 201
    },
    async (ctx, input) => {
      const group = await userService.createGroup(input, mutationActor(ctx, 'groups:write'))
      auditChange(ctx, 'group', 'create', group.id, undefined, permissionChanges({}, group.permissions))
      return group
    }
  ),
  groups.patch(
    '/groups/{id}',
    'Update a group',
    {
      assistant: {
        rule: 'admin.users',
        name: 'group.update',
        workflow: { onlyInRun: true },
        description: 'Assistants cannot change a group that the owner of their token is in'
      },
      body: groupFields.partial(),
      response: groupChange
    },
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
  groups.delete(
    '/groups/{id}',
    'Delete a group',
    {
      assistant: {
        rule: 'admin.delete',
        name: 'group.delete',
        workflow: { onlyInRun: true },
        losesData: true,
        description: 'Assistants cannot delete a group that an administrator is in'
      },
      response: groupChange
    },
    async ctx => {
      const { value, viewerRevocation } = await userService.deleteGroup(
        ctx.params.id,
        mutationActor(ctx, 'groups:write')
      )
      auditChange(ctx, 'group', 'delete', value.id, viewerRevocation)
      return { group: value, viewerRevocation }
    }
  ),
  auditRead(
    '/audit-events',
    'List audit events',
    {
      assistant: {
        rule: 'admin.read',
        name: 'audit.list',
        workflow: { fields: { resourceId: 'plain' } },
        short: [
          'events.createdAt',
          'events.actorLabel',
          'events.action',
          'events.resourceLabel',
          'events.outcome',
          'total'
        ]
      },
      query: auditQuery,
      response: auditPage
    },
    ctx => {
      requireDirectoryAdmin(ctx)
      const { page, pageSize, ...filters } = parseRouteQuery(ctx.url, auditQuery, 'Invalid audit log filter.')
      return listAuditEvents(auditFiltersFromSearchParams(filters), {
        page,
        pageSize,
        sorting: auditSortFromSearchParams(filters)
      })
    }
  )
]
