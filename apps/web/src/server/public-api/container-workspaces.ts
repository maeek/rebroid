import { containerWorkspaceTargetSchema } from '@rebroid/core/automation/targets'
import {
  containerWorkspaceSchema,
  createContainerWorkspaceSchema,
  deleteContainerWorkspaceSchema,
  setWorkspaceColorSchema,
  setWorkspaceIdleLimitSchema,
  startContainerWorkspaceSchema
} from '@rebroid/core/contracts/container-workspaces'
import { machineFilesSchema, machineFolderQuerySchema } from '@rebroid/core/contracts/machine-files'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteQuery } from '@/server/http/route-input'
import { assertAssistantMay } from '@/server/orchestrator/automations/assistant-rules'
import {
  createContainerWorkspaceAction,
  deleteContainerWorkspaceAction,
  resetContainerWorkspaceHomeAction,
  setContainerWorkspaceColorAction,
  setContainerWorkspaceIdleLimitAction,
  startContainerWorkspaceAction,
  stopContainerWorkspaceAction
} from '@/server/orchestrator/container-workspaces/actions'
import { listContainerWorkspaceFiles } from '@/server/orchestrator/container-workspaces/files'
import { readContainerWorkspace, readContainerWorkspaces } from '@/server/orchestrator/container-workspaces/reads'
import { requireFeature } from '@/server/orchestrator/features'
import { containerWorkspaceKeepsFiles } from '@/shared/model/machines/container-workspace'
import { hasText, listPageOf, listPageQuery, pageOfList, searchFilter } from './list-page'
import { actionData, resource, scopedMethod } from './operation'
import { newWorkspaceRuns, sameWorkspaceRuns, workspaceIsGone, workspaceStops } from './steps/follows'
import { workspaceTemplateOperations } from './workspace-templates'
import type { ContainerWorkspace } from '@/shared/contracts/container-workspaces'

const listQuery = listPageQuery.extend({
  owner: z
    .enum(['me', 'all'])
    .default('me')
    .describe('`all` adds those of other accounts for administrators, and changes nothing for others.'),
  search: searchFilter('Part of its name or of the name of its workspace.'),
  state: z.string().max(40).optional().describe('Such as `running` or `stopped`.')
})

// The core schemas carry names of components that this API's document does not have, so take their fields only.
const { idleLimit, image, files, server, ...fields } = containerWorkspaceSchema.shape

const listed = z.object({
  target: containerWorkspaceTargetSchema.meta({
    description:
      'Names the container in a run, a schedule, a webhook listener or a shortcut. Workflows run only on the containers of their own account.'
  }),
  name: fields.name,
  state: fields.state,
  template: z.string().nullable().meta({ description: 'The workspace it was started from, or null when it is gone.' }),
  ownerUserId: fields.ownerUserId,
  keepsHome: fields.keepsHome,
  cleanRun: fields.cleanRun,
  server: z.object(server.shape).meta({
    description:
      'Where it ran last. Its name is null on the server of Rebroid without a name, and when the server was removed.'
  })
})

const details = listed.extend({
  templateId: z.string().nullable().meta({ description: 'Without one it cannot start.' }),
  color: fields.color,
  idleLimit: z.object(idleLimit.shape),
  image: z.object(image.pick({ id: true, name: true, updateAvailable: true }).shape),
  files: z.object(files.shape),
  memoryMb: fields.memoryMb,
  cpus: fields.cpus,
  pull: z
    .object({ phase: z.string(), layersDone: z.number(), layersTotal: z.number() })
    .nullable()
    .meta({ description: 'The download of the image during a start.' }),
  problem: z.string().nullable().meta({ description: 'The error code of the last change, when it failed.' }),
  lastViewedAt: fields.lastViewedAt,
  stopsAt: fields.stopsAt,
  usedByWorkflow: fields.usedByWorkflow,
  createdAt: fields.createdAt,
  updatedAt: fields.updatedAt
})

const detailsOf = (workspace: ContainerWorkspace) => ({
  ...workspace,
  target: { kind: 'container-workspace' as const, id: workspace.id },
  template: workspace.template?.name ?? null,
  templateId: workspace.template?.id ?? null,
  problem: workspace.problem?.code ?? null
})

const byNameThenId = (left: ContainerWorkspace, right: ContainerWorkspace) =>
  left.name.localeCompare(right.name) || left.id.localeCompare(right.id)

/** For a stop that is not meant to lose files. */
const assertStopKeepsFiles = async (id: string) => {
  const workspace = await readContainerWorkspace(id)
  if (workspace.state === 'stopped' || containerWorkspaceKeepsFiles(workspace)) return
  throw new PublicActionError(
    'The files of this container are deleted when it stops. Stop it with deleteFiles if they are not needed.',
    { code: 'conflict', status: 409 }
  )
}

const filesQuery = listPageQuery.extend({
  path: machineFolderQuerySchema.shape.path,
  search: searchFilter('Part of the name.'),
  pageSize: z.coerce.number().int().min(1).max(500).default(200)
})

const workspaces = resource('container-workspaces:read', 'container-workspaces:write')
const use = {
  get: scopedMethod('GET', 'container-workspaces:use'),
  post: scopedMethod('POST', 'container-workspaces:use')
}

export const containerWorkspaceOperations = [
  // Before the operations on one container, whose id would match as well.
  ...workspaceTemplateOperations,
  workspaces.get(
    '/container-workspaces',
    'List your containers with an app or desktop',
    {
      assistant: {
        rule: 'workspace.read',
        name: 'workspace.list',
        short: ['target.id', 'name', 'state', 'template', 'keepsHome', 'cleanRun']
      },
      query: listQuery,
      response: z.object(listPageOf(listed))
    },
    async ({ actor, url }) => {
      const { owner, search, state, ...page } = parseRouteQuery(url, listQuery, 'Invalid container list query.')
      await requireFeature('feature.container-workspaces', 'api')
      const all = (await readContainerWorkspaces()).workspaces
      const wanted = all.filter(
        workspace =>
          (owner === 'all' || workspace.ownerUserId === actor.ownerUserId) &&
          (!state || workspace.state === state) &&
          hasText(search, workspace.name, workspace.template?.name)
      )
      return pageOfList(wanted.toSorted(byNameThenId).map(detailsOf), page)
    }
  ),
  workspaces.get(
    '/container-workspaces/{id}',
    'Read a container with an app or desktop',
    {
      assistant: {
        rule: 'workspace.read',
        name: 'workspace.get',
        short: [
          'name',
          'state',
          'template',
          'problem',
          'pull',
          'image.updateAvailable',
          'keepsHome',
          'cleanRun',
          'stopsAt',
          'usedByWorkflow'
        ]
      },
      response: details
    },
    async ({ params }) => detailsOf(await readContainerWorkspace(params.id))
  ),
  workspaces.post(
    '/container-workspaces',
    'Create a container from a workspace, and start it',
    {
      assistant: {
        rule: 'workspace.create',
        name: 'workspace.create',
        workflow: {
          done: newWorkspaceRuns,
          creates: {
            output: 'machine',
            undo: { uses: 'rebroid.workspace.delete', field: 'machine', with: { deleteHome: true } }
          }
        }
      },
      description:
        'Assistants also need the rule for starting containers. Answers before the start is done, which downloads an image that is new. Read the container to follow it.',
      body: z.strictObject(createContainerWorkspaceSchema.shape),
      response: details,
      status: 201
    },
    async ({ actor }, body) => {
      assertAssistantMay(actor, 'workspace.start')
      return detailsOf(await actionData(createContainerWorkspaceAction(body)))
    }
  ),
  use.post(
    '/container-workspaces/{id}/start',
    'Start a container',
    {
      assistant: {
        rule: 'workspace.start',
        name: 'workspace.start',
        workflow: { done: sameWorkspaceRuns, twin: 'machine.start' }
      },
      description: 'Answers before the start is done. Read the container to follow it.',
      body: z.strictObject(startContainerWorkspaceSchema.shape).optional(),
      response: details,
      status: 202
    },
    async ({ params }, body) =>
      detailsOf(await actionData(startContainerWorkspaceAction({ id: params.id, start: body })))
  ),
  use.post(
    '/container-workspaces/{id}/stop',
    'Stop a container',
    {
      assistant: [
        {
          rule: 'workspace.stop',
          name: 'workspace.stop',
          workflow: { done: workspaceStops, twin: 'machine.shutdown' },
          when: { deleteFiles: false },
          description: 'Refused for a container whose files would be deleted.'
        },
        {
          rule: 'workspace.stop',
          name: 'workspace.stopAndDeleteFiles',
          workflow: { done: workspaceStops },
          losesData: true,
          when: { deleteFiles: true },
          description: 'Also for a container whose files are deleted when it stops.'
        }
      ],
      description:
        'With `keepsHome` the home folder stays, unless this is a `cleanRun`. All other files are deleted for good.',
      body: z
        .strictObject({
          deleteFiles: z
            .boolean()
            .default(false)
            .describe('Stop it although its files are deleted. A saved home folder stays in any case.')
        })
        .optional(),
      response: details,
      status: 202
    },
    async ({ params }, body) => {
      if (!body?.deleteFiles) await assertStopKeepsFiles(params.id)
      return detailsOf(await actionData(stopContainerWorkspaceAction(params.id)))
    }
  ),
  workspaces.patch(
    '/container-workspaces/{id}/idle-limit',
    'Set when a container stops because nobody watches it',
    {
      assistant: {
        rule: 'workspace.update',
        name: 'workspace.setIdleLimit',
        permissions: ['container-workspaces:change-idle-limit']
      },
      body: z.strictObject(setWorkspaceIdleLimitSchema.shape),
      response: details
    },
    async ({ params }, limit) =>
      detailsOf(await actionData(setContainerWorkspaceIdleLimitAction({ id: params.id, limit })))
  ),
  workspaces.patch(
    '/container-workspaces/{id}/color',
    'Set the color of the icon of a container',
    {
      assistant: {
        rule: 'workspace.update',
        name: 'workspace.setColor',
        permissions: ['container-workspaces:operate']
      },
      body: z.strictObject(setWorkspaceColorSchema.shape),
      response: details
    },
    async ({ params }, change) =>
      detailsOf(await actionData(setContainerWorkspaceColorAction({ id: params.id, change })))
  ),
  workspaces.post(
    '/container-workspaces/{id}/reset-home',
    'Delete the saved home folder of a stopped container',
    {
      assistant: { rule: 'workspace.delete', name: 'workspace.resetHome', losesData: true },
      description: 'All its files and settings are gone for good. It starts with an empty home folder.',
      response: details
    },
    async ({ params }) => detailsOf(await actionData(resetContainerWorkspaceHomeAction(params.id)))
  ),
  workspaces.delete(
    '/container-workspaces/{id}',
    'Delete a container',
    {
      assistant: {
        rule: 'workspace.delete',
        name: 'workspace.delete',
        workflow: { done: workspaceIsGone, heldMachine: 'ends' },
        losesData: true
      },
      description:
        'Stops it first. Files outside a saved home folder are gone for good. Without `deleteHome` the volume with that folder stays on the server, but no container uses it any more.',
      body: z.strictObject({ deleteHome: deleteContainerWorkspaceSchema.shape.deleteHome.default(false) }).optional(),
      response: z.object({ id: z.string() }),
      status: 202
    },
    async ({ params }, body) =>
      actionData(deleteContainerWorkspaceAction({ id: params.id, removal: { deleteHome: body?.deleteHome ?? false } }))
  ),
  use.get(
    '/container-workspaces/{id}/files',
    'List the files in the home folder of a container',
    {
      assistant: { rule: 'workspace.read', name: 'workspace.listFiles', short: ['name', 'kind', 'bytes'] },
      description: 'Needs the permission to control its screen.',
      query: filesQuery,
      response: z.object({
        ...listPageOf(z.object(machineFilesSchema.shape.entries.element.shape)),
        truncated: machineFilesSchema.shape.truncated,
        root: machineFilesSchema.shape.root
      })
    },
    async ({ params, request, url }) => {
      const { search, page, pageSize } = parseRouteQuery(url, filesQuery, 'Invalid folder or page.')
      const { entries, truncated, root } = await listContainerWorkspaceFiles(params.id, request)
      return {
        ...pageOfList(
          entries.filter(({ name }) => hasText(search, name)),
          { page, pageSize }
        ),
        truncated,
        root
      }
    }
  )
]
