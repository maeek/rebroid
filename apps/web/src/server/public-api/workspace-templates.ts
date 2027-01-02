import {
  saveWorkspaceTemplateSchema,
  workspaceCatalogSchema,
  workspaceTemplateSchema
} from '@rebroid/core/contracts/container-workspaces'
import { saveWorkspaceRegistrySchema, workspaceRegistrySchema } from '@rebroid/core/contracts/workspace-registries'
import { z } from 'zod'
import { PublicActionError } from '@/server/errors/public-action-error'
import { parseRouteQuery } from '@/server/http/route-input'
import {
  readContainerWorkspaceCatalog,
  readWorkspaceRegistries,
  readWorkspaceTemplate,
  readWorkspaceTemplates
} from '@/server/orchestrator/container-workspaces/reads'
import {
  deleteWorkspaceRegistryAction,
  saveWorkspaceRegistryAction
} from '@/server/orchestrator/container-workspaces/registry-actions'
import {
  deleteWorkspaceTemplateAction,
  saveWorkspaceTemplateAction
} from '@/server/orchestrator/container-workspaces/template-actions'
import {
  changedTemplateRequest,
  newTemplateRequest
} from '@/server/orchestrator/container-workspaces/template-requests'
import { hasText, listPageOf, listPageQuery, pageOfList, searchFilter } from './list-page'
import { actionData, resource } from './operation'
import type { WorkspaceRegistry, WorkspaceTemplate } from '@/shared/contracts/container-workspaces'

/** What accounts start containers from, and the catalogues of images behind it. The console calls a template a workspace. */

const administrators = 'For administrators only.'

// The core schemas carry names of components that this API's document does not have, so take their fields only.
const { management, image: templateImage, ...fields } = workspaceTemplateSchema.shape
const { settings: saved, ...managed } = management.unwrap().shape
const { network, environment, ...options } = saved.unwrap().shape
const { name: variableName, value: variableValue } = environment.element.shape

const template = z.object({
  id: fields.id,
  name: fields.name,
  description: fields.description,
  enabled: fields.enabled,
  image: z.object(templateImage.shape),
  home: fields.home,
  containersPerUser: fields.containersPerUser,
  idleMinutes: fields.idleMinutes,
  needsFirewall: fields.needsFirewall
})

const templateDetails = template.extend({
  color: fields.color,
  createdAt: fields.createdAt,
  updatedAt: fields.updatedAt,
  ...managed,
  settings: z
    .object({
      ...options,
      network: z.object(network.shape),
      environment: z
        .array(z.object({ name: z.string() }))
        .meta({ description: 'The names of its variables. Their values can be secrets, so they are left out.' })
    })
    .nullable()
    .meta({ description: 'Null when this release cannot read what was saved.' })
})

const detailsOf = ({ management: managedBy, ...rest }: WorkspaceTemplate) => ({ ...rest, ...managedBy })

const [catalogueImage, ownImage] = saveWorkspaceTemplateSchema.shape.image.options
const changes = {
  ...saveWorkspaceTemplateSchema.omit({ image: true, settings: true }).partial().shape,
  servers: saveWorkspaceTemplateSchema.shape.servers.meta({
    description:
      'The ids of the hosts its containers may run on, and null for every one. `local` is the server Rebroid runs on. Each starts on the one with the most free memory that the account may use.',
    example: ['local']
  }),
  image: z.discriminatedUnion('source', [z.strictObject(catalogueImage.shape), z.strictObject(ownImage.shape)]),
  settings: z
    .strictObject({
      ...z.object(options).partial().shape,
      network: z.strictObject(network.shape).partial().optional(),
      environment: z
        .array(
          z.strictObject({
            name: variableName,
            value: variableValue.optional().describe('Left out, the variable keeps its saved value.')
          })
        )
        .max(64)
        .optional()
        .describe('All variables that it shall have. Those that are left out are removed.')
    })
    .optional()
}

const templatesQuery = listPageQuery.extend({ search: searchFilter('Part of the name or the description.') })

const catalogImage = workspaceCatalogSchema.shape.images.element.shape
const imagesQuery = listPageQuery.extend({
  search: searchFilter('Part of the id, the name or the category.')
})

const { url: registryUrl, ...registryFields } = workspaceRegistrySchema.shape
const registry = z.object({
  ...registryFields,
  url: registryUrl.meta({ description: 'Without a query, which can hold a key.' })
})

const registryOf = ({ url, ...rest }: WorkspaceRegistry) => {
  const { origin, pathname } = new URL(url)
  return { ...rest, url: `${origin}${pathname}` }
}

const byNameThenId = (left: { id: string; name: string }, right: { id: string; name: string }) =>
  left.name.localeCompare(right.name) || left.id.localeCompare(right.id)

const workspaces = resource('container-workspaces:read', 'container-workspaces:write')

export const workspaceTemplateOperations = [
  workspaces.get(
    '/container-workspaces/templates',
    'List the workspaces that you can start containers from',
    {
      assistant: {
        rule: 'workspace.read',
        name: 'workspace.listTemplates',
        short: ['id', 'name', 'enabled', 'image.name', 'home']
      },
      description: 'Administrators also get those that are not offered to others.',
      query: templatesQuery,
      response: z.object(listPageOf(template))
    },
    async ({ url }) => {
      const { search, ...page } = parseRouteQuery(url, templatesQuery, 'Invalid workspace filter or pagination.')
      const { templates } = await readWorkspaceTemplates()
      const found = templates.filter(({ name, description }) => hasText(search, name, description))
      return pageOfList(found.toSorted(byNameThenId), page)
    }
  ),
  workspaces.get(
    '/container-workspaces/templates/{id}',
    'Read what a workspace sets for its containers',
    {
      assistant: {
        rule: 'workspace.read',
        name: 'workspace.getTemplate',
        short: [
          'name',
          'enabled',
          'image.id',
          'home',
          'containersPerUser',
          'idleMinutes',
          'audience',
          'groupIds',
          'servers',
          'containers',
          'settings.memoryMb',
          'settings.cpus',
          'settings.network'
        ],
        administrator: true
      },
      description: administrators,
      response: templateDetails
    },
    async ({ params }) => detailsOf(await readWorkspaceTemplate(params.id))
  ),
  workspaces.post(
    '/container-workspaces/templates',
    'Create a workspace that accounts can start containers from',
    {
      assistant: {
        rule: 'workspace.templates',
        name: 'workspace.createTemplate',
        workflow: {
          done: 'at-once',
          creates: {
            output: 'template',
            undo: { uses: 'rebroid.workspace.deleteTemplate', field: 'template', with: {} }
          },
          fields: { 'image.id': 'plain' }
        }
      },
      description: `${administrators} By default everyone can use it, on any server, with internet access, a saved home folder and the size that suits the image.`,
      body: z.strictObject({ ...changes, name: saveWorkspaceTemplateSchema.shape.name }),
      response: templateDetails,
      status: 201
    },
    async (_, body) =>
      detailsOf(await actionData(saveWorkspaceTemplateAction({ id: null, ...(await newTemplateRequest(body)) })))
  ),
  workspaces.patch(
    '/container-workspaces/templates/{id}',
    'Change a workspace, or offer it or stop offering it with `enabled`',
    {
      assistant: {
        rule: 'workspace.templates',
        name: 'workspace.updateTemplate',
        workflow: { fields: { 'image.id': 'plain' } }
      },
      description: `${administrators} What is left out stays. Its containers get the change at their next start.`,
      body: z.strictObject({ ...changes, image: changes.image.optional() }),
      response: templateDetails
    },
    async ({ params }, body) =>
      detailsOf(
        await actionData(
          saveWorkspaceTemplateAction({ id: params.id, ...(await changedTemplateRequest(params.id, body)) })
        )
      )
  ),
  workspaces.delete(
    '/container-workspaces/templates/{id}',
    'Delete a workspace that containers are started from',
    {
      assistant: { rule: 'workspace.templates', name: 'workspace.deleteTemplate', losesData: true },
      description: `${administrators} Containers made from it stay, and cannot start again.`,
      response: z.object({ id: z.string() })
    },
    async ({ params }) => {
      await actionData(deleteWorkspaceTemplateAction(params.id))
      return { id: params.id }
    }
  ),
  workspaces.get(
    '/container-workspaces/images',
    'List the images that a workspace can use',
    {
      assistant: {
        rule: 'workspace.read',
        name: 'workspace.listImages',
        short: ['id', 'name', 'category', 'downloadMb']
      },
      query: imagesQuery,
      response: z.object({
        ...listPageOf(
          z.object({
            id: catalogImage.id,
            name: catalogImage.name,
            category: catalogImage.category,
            registry: catalogImage.registry,
            takesArguments: catalogImage.takesArguments,
            downloadMb: catalogImage.downloadMb,
            defaults: z.object(catalogImage.defaults.shape)
          })
        ),
        limits: z.object(workspaceCatalogSchema.shape.limits.shape).meta({
          description: 'What the running containers of one account can use together.'
        }),
        idleMinutes: workspaceCatalogSchema.shape.idleMinutes
      })
    },
    async ({ url }) => {
      const { search, ...page } = parseRouteQuery(url, imagesQuery, 'Invalid image query.')
      const { images, limits, idleMinutes } = await readContainerWorkspaceCatalog()
      const found = images.filter(({ id, name, category }) => hasText(search, id, name, category))
      return { ...pageOfList(found, page), limits, idleMinutes }
    }
  ),
  workspaces.get(
    '/container-workspaces/registries',
    'List the added registries of workspace images',
    {
      assistant: {
        rule: 'workspace.read',
        name: 'workspace.listRegistries',
        short: ['id', 'name', 'images', 'refreshedAt'],
        administrator: true
      },
      description: administrators,
      response: z.array(registry)
    },
    async () => (await readWorkspaceRegistries()).registries.map(registryOf)
  ),
  workspaces.post(
    '/container-workspaces/registries',
    'Add a registry of workspace images',
    {
      assistant: {
        rule: 'workspace.templates',
        name: 'workspace.addRegistry',
        workflow: {
          done: 'at-once',
          creates: {
            output: 'registry',
            undo: { uses: 'rebroid.workspace.deleteRegistry', field: 'registry', with: {} }
          }
        }
      },
      description: `${administrators} Reads the JSON file behind the link once and offers the images in it.`,
      body: z.strictObject(saveWorkspaceRegistrySchema.shape),
      response: registry,
      status: 201
    },
    async (_, { url }) => registryOf(await actionData(saveWorkspaceRegistryAction({ id: null, url })))
  ),
  workspaces.patch(
    '/container-workspaces/registries/{id}',
    'Give a registry of workspace images another link',
    {
      assistant: { rule: 'workspace.templates', name: 'workspace.updateRegistry' },
      description: `${administrators} Reads the JSON file behind the new link.`,
      body: z.strictObject(saveWorkspaceRegistrySchema.shape),
      response: registry
    },
    async ({ params }, { url }) => registryOf(await actionData(saveWorkspaceRegistryAction({ id: params.id, url })))
  ),
  workspaces.post(
    '/container-workspaces/registries/{id}/refresh',
    'Read a registry of workspace images again',
    {
      assistant: { rule: 'workspace.templates', name: 'workspace.refreshRegistry' },
      description: `${administrators} Workspaces use the images that it names from the next start of their containers.`,
      response: registry
    },
    async ({ params }) => {
      const known = (await readWorkspaceRegistries()).registries.find(({ id }) => id === params.id)
      if (!known) throw new PublicActionError('The registry no longer exists.', { code: 'not_found', status: 404 })
      return registryOf(await actionData(saveWorkspaceRegistryAction({ id: known.id, url: known.url })))
    }
  ),
  workspaces.delete(
    '/container-workspaces/registries/{id}',
    'Remove a registry of workspace images',
    {
      assistant: { rule: 'workspace.templates', name: 'workspace.deleteRegistry', losesData: true },
      description: `${administrators} Workspaces that use its images stay, but nothing starts from them, even when the registry is added again.`,
      response: z.object({ id: z.string() })
    },
    async ({ params }) => {
      await actionData(deleteWorkspaceRegistryAction(params.id))
      return { id: params.id }
    }
  )
]
