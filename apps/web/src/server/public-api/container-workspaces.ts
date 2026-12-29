import { containerWorkspaceTargetSchema } from '@rebroid/core/automation/targets'
import { containerWorkspaceSchema } from '@rebroid/core/contracts/container-workspaces'
import { z } from 'zod'
import { assertPermission } from '@/server/auth/permission-errors'
import { parseRouteQuery } from '@/server/http/route-input'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { requireFeature } from '@/server/orchestrator/features'
import { scopedMethod } from './operation'

const pageQuery = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
})

const containerWorkspace = z.strictObject({
  target: containerWorkspaceTargetSchema.meta({
    description: 'Names the container in a run, a schedule, a webhook listener or a shortcut.'
  }),
  name: z.string(),
  state: containerWorkspaceSchema.shape.state,
  template: z.string().nullable().meta({ description: 'The workspace it was started from, or null when it is gone.' })
})

type ContainerWorkspace = z.output<typeof containerWorkspace>

const byNameThenId = (left: ContainerWorkspace, right: ContainerWorkspace) =>
  left.name.localeCompare(right.name) || left.target.id.localeCompare(right.target.id)

const containerWorkspacesRead = scopedMethod('GET', 'container-workspaces:read')

export const containerWorkspaceOperations = [
  containerWorkspacesRead(
    '/container-workspaces',
    'List your containers with an app or desktop',
    {
      description: 'Lists the containers that the account owns, which are those it can run workflows on.',
      query: pageQuery,
      response: z.strictObject({
        items: z.array(containerWorkspace),
        total: z.number(),
        page: z.number(),
        pageSize: z.number()
      })
    },
    async ({ actor, url }) => {
      const { page, pageSize } = parseRouteQuery(url, pageQuery, 'Invalid container pagination.')
      await requireFeature('feature.container-workspaces', 'api')
      assertPermission(
        actor.permissions,
        'container-workspaces:view',
        'You do not have permission to view container workspaces.'
      )
      // Also for an administrator: a workflow runs only on a container that its own account owns.
      const { workspaces } = await containerWorkspacesClient.list({ userId: actor.ownerUserId, scope: 'owner' })
      const items = workspaces
        .map(({ id, name, state, template }): ContainerWorkspace => ({
          target: { kind: 'container-workspace', id },
          name,
          state,
          template: template?.name ?? null
        }))
        .toSorted(byNameThenId)
      const start = (page - 1) * pageSize
      return { items: items.slice(start, start + pageSize), total: items.length, page, pageSize }
    }
  )
]
