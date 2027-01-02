import { remoteDesktopPorts } from '@rebroid/core/contracts/remote-desktop-values'
import {
  createRemoteDesktopSchema,
  remoteDesktopAttemptsSchema,
  remoteDesktopCheckSchema,
  remoteDesktopFields,
  remoteDesktopHostsSchema,
  remoteDesktopSchema,
  updateRemoteDesktopSchema
} from '@rebroid/core/contracts/remote-desktops'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import { requireFeature } from '@/server/orchestrator/features'
import {
  createRemoteDesktopAction,
  deleteRemoteDesktopAction,
  updateRemoteDesktopAction
} from '@/server/orchestrator/remote-desktops/actions'
import { checkRemoteDesktop, readRemoteDesktopAttempts } from '@/server/orchestrator/remote-desktops/diagnostics'
import {
  readRemoteDesktop,
  readRemoteDesktopHosts,
  readRemoteDesktops
} from '@/server/orchestrator/remote-desktops/reads'
import { hasText, listPageOf, listPageQuery, pageOfList, searchFilter } from './list-page'
import { actionData, resource } from './operation'
import type { RemoteDesktop } from '@/shared/contracts/remote-desktops'

const listQuery = listPageQuery.extend({ search: searchFilter('Part of the name or the address.') })

// The core schemas carry names of components that this API's document does not have, so take their fields only.
const { options, identity, connectsFrom, ...fields } = remoteDesktopSchema.omit({ signInId: true }).shape

const connecting = z.object(connectsFrom.shape).describe('The host that connects to it.')
const listed = z.object({
  id: fields.id,
  name: fields.name,
  protocol: fields.protocol,
  host: fields.host,
  port: fields.port,
  connectsFrom: connecting,
  username: fields.username,
  ownerUserId: fields.ownerUserId,
  lastOpenedAt: fields.lastOpenedAt
})
const details = z.object({
  ...fields,
  connectsFrom: connecting,
  options: z.object(options.shape),
  usesSavedSignIn: z
    .boolean()
    .meta({ description: 'Whether Rebroid signs in with a sign-in that you saved. It is chosen in the console only.' }),
  identity: z.object(identity.shape)
})
const detailsOf = ({ signInId, ...desktop }: RemoteDesktop) => ({ ...desktop, usesSavedSignIn: signInId !== null })

/** A field that stays as it is when it is left out, where the console's request has a default for it. */
const kept = <Field extends z.ZodType>(field: z.ZodDefault<Field>) =>
  field
    .unwrap()
    .optional()
    .meta({ ...field.meta() })

const optionFields = remoteDesktopFields.options.unwrap().shape
const changes = {
  // `hostId` would be the same word as `host` in a step.
  agentId: createRemoteDesktopSchema.shape.hostId,
  username: kept(remoteDesktopFields.username),
  options: z
    .strictObject({
      command: kept(optionFields.command),
      viewOnly: kept(optionFields.viewOnly),
      exclusive: kept(optionFields.exclusive),
      keyboardLayout: kept(optionFields.keyboardLayout),
      effects: kept(optionFields.effects)
    })
    .optional(),
  port: remoteDesktopFields.port
    .optional()
    .describe('Left out for a new one or with another protocol, it is the usual port of the protocol.')
}

/**
 * The saved sign-in of the caller stays only where it was chosen for: at the same address from the same host, and with
 * the same SSH command. A new one would otherwise get a password that a person never meant for it.
 */
const signInFor = (
  before: RemoteDesktop,
  after: Pick<RemoteDesktop, 'protocol' | 'host' | 'port' | 'options'> & { hostId: string }
) =>
  before.protocol === after.protocol &&
  before.host === after.host &&
  before.port === after.port &&
  before.connectsFrom.hostId === after.hostId &&
  before.options.command === after.options.command
    ? before.signInId
    : null

const desktops = resource('remote-desktops:read', 'remote-desktops:write')

export const remoteDesktopOperations = [
  desktops.get(
    '/remote-desktops',
    'List saved remote desktops',
    {
      assistant: {
        rule: 'remote.read',
        name: 'remote.list',
        short: ['id', 'name', 'protocol', 'host', 'port', 'connectsFrom', 'username']
      },
      description: 'Administrators get those of every account.',
      query: listQuery,
      response: z.object({
        ...listPageOf(listed),
        available: z.boolean().meta({
          description:
            'False while the server that Rebroid runs on cannot connect to any of them. Those behind an agent do not need it.'
        })
      })
    },
    async ({ url }) => {
      const { search, ...page } = parseRouteQuery(url, listQuery, 'Invalid remote desktop filter or pagination.')
      await requireFeature('feature.remote-desktops', 'api')
      const { remoteDesktops, available } = await readRemoteDesktops()
      const found = remoteDesktops
        .filter(({ name, host }) => hasText(search, name, host))
        .toSorted((left, right) => left.name.localeCompare(right.name) || left.id.localeCompare(right.id))
      return { ...pageOfList(found, page), available }
    }
  ),
  desktops.get(
    '/remote-desktops/hosts',
    'List where remote desktops can connect from',
    {
      assistant: { rule: 'remote.read', name: 'remote.listHosts', short: ['id', 'name', 'state'] },
      description:
        'The server that Rebroid runs on, and the agents that an administrator turned remote desktops on for and that your account may use. Needs the permission to add remote desktops.',
      response: z.array(z.object(remoteDesktopHostsSchema.shape.hosts.element.shape))
    },
    async () => (await readRemoteDesktopHosts()).hosts
  ),
  desktops.get(
    '/remote-desktops/{id}',
    'Read a saved remote desktop',
    {
      assistant: {
        rule: 'remote.read',
        name: 'remote.get',
        short: [
          'name',
          'protocol',
          'host',
          'port',
          'connectsFrom',
          'username',
          'options',
          'usesSavedSignIn',
          'identity.offered'
        ]
      },
      response: details
    },
    async ({ params }) => detailsOf(await readRemoteDesktop(params.id))
  ),
  desktops.post(
    '/remote-desktops',
    'Save a remote desktop',
    {
      assistant: {
        rule: 'remote.write',
        name: 'remote.create',
        workflow: {
          done: 'at-once',
          creates: {
            output: 'remoteDesktop',
            undo: { uses: 'rebroid.remote.delete', field: 'remoteDesktop', with: {} }
          }
        }
      },
      description: 'Nothing connects to it yet. A password or key for it is saved in the console only.',
      body: z.strictObject({
        ...changes,
        name: createRemoteDesktopSchema.shape.name,
        protocol: createRemoteDesktopSchema.shape.protocol,
        host: createRemoteDesktopSchema.shape.host,
        color: createRemoteDesktopSchema.shape.color
      }),
      response: details,
      status: 201
    },
    async (_ctx, { port, agentId, ...body }) =>
      detailsOf(
        await actionData(
          createRemoteDesktopAction({
            ...body,
            port: port ?? remoteDesktopPorts[body.protocol],
            ...(agentId && { hostId: agentId })
          })
        )
      )
  ),
  desktops.patch(
    '/remote-desktops/{id}',
    'Change a saved remote desktop',
    {
      assistant: { rule: 'remote.write', name: 'remote.update' },
      description:
        'What is left out stays. Another protocol, host, port or agent ends open sessions and forgets the trusted certificate or host key. These, and another SSH command, also end the use of the saved sign-in.',
      body: z.strictObject({
        ...changes,
        name: updateRemoteDesktopSchema.shape.name.optional(),
        protocol: updateRemoteDesktopSchema.shape.protocol.optional(),
        host: updateRemoteDesktopSchema.shape.host.optional(),
        color: updateRemoteDesktopSchema.shape.color
      }),
      response: details
    },
    async ({ params }, body) => {
      const before = await readRemoteDesktop(params.id)
      const protocol = body.protocol ?? before.protocol
      const after = {
        name: body.name ?? before.name,
        protocol,
        host: body.host ?? before.host,
        port: body.port ?? (protocol === before.protocol ? before.port : remoteDesktopPorts[protocol]),
        hostId: body.agentId ?? before.connectsFrom.hostId,
        username: body.username ?? before.username,
        options: { ...before.options, ...body.options },
        ...(body.color !== undefined && { color: body.color })
      }
      return detailsOf(
        await actionData(
          updateRemoteDesktopAction({ id: before.id, desktop: { ...after, signInId: signInFor(before, after) } })
        )
      )
    }
  ),
  desktops.delete(
    '/remote-desktops/{id}',
    'Delete a saved remote desktop',
    {
      assistant: { rule: 'remote.delete', name: 'remote.delete', losesData: true },
      description: 'Ends its open sessions. The computer itself is not touched.',
      response: z.object({ id: z.string() })
    },
    async ({ params }) => {
      await actionData(deleteRemoteDesktopAction(params.id))
      return { id: params.id }
    }
  ),
  desktops.post(
    '/remote-desktops/{id}/check',
    'Check the connection to a remote desktop',
    {
      assistant: { rule: 'remote.write', name: 'remote.check' },
      description:
        'Connects to the computer without signing in, which can take 25 seconds. Needs the permission to open remote desktops.',
      response: z.object({
        ...remoteDesktopCheckSchema.shape,
        steps: z.array(z.object(remoteDesktopCheckSchema.shape.steps.element.shape)),
        algorithms: z.object(remoteDesktopCheckSchema.shape.algorithms.unwrap().shape).nullable()
      })
    },
    async ({ params }) => checkRemoteDesktop(params.id)
  ),
  desktops.get(
    '/remote-desktops/{id}/attempts',
    'List your last attempts to connect to a remote desktop',
    {
      assistant: { rule: 'remote.read', name: 'remote.listAttempts', short: ['at', 'problem', 'methods'] },
      description: 'The newest first. Needs the permission to open remote desktops.',
      response: z.array(z.object(remoteDesktopAttemptsSchema.shape.attempts.element.shape))
    },
    async ({ params }) => (await readRemoteDesktopAttempts(params.id)).attempts
  )
]
