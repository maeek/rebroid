import { accountIdSchema } from '@rebroid/core/contracts/accounts'
import { hostIdSchema } from '@rebroid/core/virtual-machines/common'
import { machineAnnotationSchema } from '@rebroid/core/virtual-machines/metadata'
import {
  createMachineFromTemplateSchema,
  createMachineResponseSchema,
  createMachineSchema,
  creationOptionsSchema,
  deleteMachineResponseSchema,
  deleteMachineSchema,
  importMachineSchema,
  machineImportPlanSchema,
  machineTemplateSchema,
  machineXmlPreviewSchema,
  planMachineImportSchema,
  previewMachineXmlSchema,
  removalPlanSchema,
  saveMachineTemplateSchema
} from '@rebroid/core/virtual-machines/provisioning'
import { volumeSchema } from '@rebroid/core/virtual-machines/storage'
import { z } from 'zod'
import { parseRouteQuery } from '@/server/http/route-input'
import {
  assignVirtualMachineOwnerAction,
  releaseVirtualMachineAction
} from '@/server/orchestrator/virtual-machines/actions/adoption-actions'
import {
  createVirtualMachineAction,
  createVirtualMachineFromTemplateAction,
  deleteVirtualMachineAction,
  deleteVirtualMachineTemplateAction,
  importVirtualMachineAction,
  saveVirtualMachineTemplateAction
} from '@/server/orchestrator/virtual-machines/actions/provisioning-actions'
import {
  planVirtualMachineImport,
  previewNewMachineXml,
  readCreationOptions,
  readMachineRemovalPlan,
  readMachineTemplate,
  readMachineTemplates
} from '@/server/orchestrator/virtual-machines/provisioning-reads'
import { readMachineAccounts } from '@/server/orchestrator/virtual-machines/reads'
import { recipeInput } from '@/server/orchestrator/virtual-machines/recipe-input'
import { hasText, searchFilter } from './list-page'
import {
  done,
  doneAfter,
  machinePath,
  machines,
  machineView,
  readDetails,
  refOf,
  resultOf,
  viewOf
} from './virtual-machine-view'
import type { ActionResult } from '@/shared/actions/action-result'
import type { CreateMachineResponse } from '@rebroid/core/virtual-machines/provisioning'

const optionsQuery = z.object({
  poolUuid: z.guid().optional().describe('Only the volumes of this pool.'),
  search: searchFilter('Part of the name of a volume.'),
  // A pool of a host can have thousands.
  volumes: z.coerce.number().int().min(0).max(200).default(50).describe('How many volumes to list at most.')
})
const ownersQuery = z.object({ search: searchFilter('Part of the name or the user name.') })
const options = creationOptionsSchema.shape
const pool = options.pools.element.shape
const network = options.networks.element.shape
const volume = volumeSchema.shape

const created = machineView.extend({ incomplete: createMachineResponseSchema.shape.incomplete })
const createdMachine = async (result: Promise<ActionResult<CreateMachineResponse>>) => {
  const { host, machine, incomplete } = await resultOf(result)
  return { ...viewOf(machine, host), incomplete }
}

const onHost = hostIdSchema.describe('The host that the machine runs on.')
const newOwner = createMachineSchema.shape.ownerUserId.describe(
  'The account that owns the machine. Left out, it is yours; with null only administrators see it.'
)

const template = z.object(machineTemplateSchema.shape)
const templateInput = z.strictObject({ ...saveMachineTemplateSchema.shape, recipe: recipeInput })

export const machineProvisioningOperations = [
  readDetails(
    '/hosts/{hostId}/virtual-machine-options',
    'Read what a new virtual machine on a host can use',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getCreateOptions',
        short: [
          'capabilities.maxVcpus',
          'capabilities.memoryMib',
          'capabilities.firmware',
          'capabilities.tpm',
          'presets.id',
          'pools.uuid',
          'pools.name',
          'pools.availableBytes',
          'volumes.poolUuid',
          'volumes.name',
          'matchingVolumes',
          'networks.name',
          'networks.state',
          'networks.bridge'
        ],
        administrator: true
      },
      description:
        'For administrators. What the host supports, good values for each operating system, and its running storage pools, volumes and networks. `matchingVolumes` also counts volumes that are not listed.',
      query: optionsQuery,
      response: z.object({
        capabilities: options.capabilities,
        presets: options.presets,
        pools: z.array(
          z.object({
            uuid: pool.uuid,
            name: pool.name,
            capacityBytes: pool.capacityBytes,
            availableBytes: pool.availableBytes
          })
        ),
        volumes: z.array(
          z.object({
            poolUuid: volume.poolUuid,
            name: volume.name,
            format: volume.format,
            capacityBytes: volume.capacityBytes
          })
        ),
        matchingVolumes: z.number(),
        networks: z.array(
          z.object({ name: network.name, state: network.state, forward: network.forward, bridge: network.bridge })
        )
      })
    },
    async ({ params, url, request }) => {
      const { poolUuid, search, volumes: shown } = parseRouteQuery(url, optionsQuery, 'Invalid volume filter.')
      const answer = await readCreationOptions(params.hostId, request.signal)
      const volumes = answer.volumes.filter(
        ({ name, poolUuid: of }) => (!poolUuid || of.toLowerCase() === poolUuid.toLowerCase()) && hasText(search, name)
      )
      return { ...answer, volumes: volumes.slice(0, shown), matchingVolumes: volumes.length }
    }
  ),
  machines.post(
    '/virtual-machines',
    'Create a virtual machine',
    {
      assistant: { rule: 'vm.create', name: 'vm.create', administrator: true, also: { start: 'vm.start' } },
      description:
        'For administrators; others create machines from templates. Read what the host offers first. A disk that is copied can take minutes.',
      body: z.strictObject({
        hostId: onHost,
        ...createMachineSchema.shape,
        recipe: recipeInput,
        ownerUserId: newOwner
      }),
      response: created,
      status: 201
    },
    async (_, { hostId, ...machine }) => createdMachine(createVirtualMachineAction({ hostId, machine }))
  ),
  machines.post(
    '/virtual-machines/preview',
    'Read the domain XML that a new virtual machine would get',
    {
      assistant: { rule: 'vm.create', name: 'vm.previewXml', administrator: true },
      description: 'For administrators. Nothing is created. Send the XML back as `xml` to change it before creating.',
      body: z.strictObject({ hostId: onHost, name: previewMachineXmlSchema.shape.name, recipe: recipeInput }),
      response: z.object(machineXmlPreviewSchema.shape)
    },
    async (_, { hostId, ...machine }) => previewNewMachineXml(hostId, machine)
  ),
  machines.post(
    '/virtual-machines/import',
    'Create a virtual machine from a domain XML',
    {
      assistant: { rule: 'vm.create', name: 'vm.import', administrator: true, also: { start: 'vm.start' } },
      description:
        'For administrators. The disks have to be on the host already. Plan the import first: it says what is missing and what the machine reaches on the host.',
      body: z.strictObject({ hostId: onHost, ...importMachineSchema.shape, ownerUserId: newOwner }),
      response: created,
      status: 201
    },
    async (_, { hostId, ...machine }) => createdMachine(importVirtualMachineAction({ hostId, machine }))
  ),
  machines.post(
    '/virtual-machines/import/plan',
    'Check what a domain XML becomes on a host',
    {
      assistant: { rule: 'vm.create', name: 'vm.planImport', administrator: true },
      description: 'For administrators. Nothing is created.',
      body: z.strictObject({ hostId: onHost, ...planMachineImportSchema.shape }),
      response: z.object(machineImportPlanSchema.omit({ host: true }).shape)
    },
    // It goes on without the caller, so that the same key gets its answer later.
    (_, { hostId, xml }) => planVirtualMachineImport(hostId, { xml })
  ),
  readDetails(
    '/virtual-machine-templates',
    'List the templates for new virtual machines',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.listTemplates',
        short: [
          'id',
          'name',
          'enabled',
          'hostId',
          'summary.osPreset',
          'summary.vcpus',
          'summary.memoryMib',
          'maxPerUser',
          'ownedByCaller'
        ]
      },
      description: 'Those that the account can create machines from, or all of them for an administrator.',
      response: z.array(template.omit({ recipe: true }))
    },
    async ({ request }) => (await readMachineTemplates(request.signal)).templates
  ),
  readDetails(
    '/virtual-machine-templates/{id}',
    'Read a template for virtual machines',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getTemplate',
        short: ['name', 'description', 'enabled', 'hostId', 'maxPerUser', 'recipe']
      },
      response: template
    },
    async ({ params }) => readMachineTemplate(params.id)
  ),
  machines.post(
    '/virtual-machine-templates',
    'Add a template for virtual machines',
    {
      assistant: { rule: 'vm.templates', name: 'vm.createTemplate' },
      description: 'For administrators. While it is enabled, everyone who can create machines can use it.',
      body: templateInput,
      response: template,
      status: 201
    },
    async (_, body) => resultOf(saveVirtualMachineTemplateAction({ id: null, ...body }))
  ),
  machines.patch(
    '/virtual-machine-templates/{id}',
    'Replace a template for virtual machines',
    {
      assistant: { rule: 'vm.templates', name: 'vm.updateTemplate' },
      description: 'For administrators. Read the template and send all of it back with your changes.',
      body: templateInput,
      response: template
    },
    async ({ params }, body) => resultOf(saveVirtualMachineTemplateAction({ id: params.id, ...body }))
  ),
  machines.delete(
    '/virtual-machine-templates/{id}',
    'Delete a template for virtual machines',
    {
      assistant: { rule: 'vm.templates', name: 'vm.deleteTemplate', losesData: true },
      description: 'For administrators. Machines made from it stay.',
      response: done
    },
    async ({ params }) => doneAfter(deleteVirtualMachineTemplateAction(params.id))
  ),
  machines.post(
    '/virtual-machine-templates/{id}/machines',
    'Create a virtual machine from a template',
    {
      assistant: { rule: 'vm.create', name: 'vm.createFromTemplate', also: { start: 'vm.start' } },
      description: 'The machine belongs to the account. A disk that is copied can take minutes.',
      body: z.strictObject(createMachineFromTemplateSchema.shape),
      response: created,
      status: 201
    },
    async ({ params }, machine) =>
      createdMachine(createVirtualMachineFromTemplateAction({ templateId: params.id, machine }))
  ),
  readDetails(
    `${machinePath}/removal`,
    'List the disks that can be deleted with a virtual machine',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.getRemovalPlan',
        short: [
          'disks.target',
          'disks.volume.poolUuid',
          'disks.volume.name',
          'disks.source',
          'disks.sharedWith',
          'disks.deletable',
          'disks.suggested'
        ]
      },
      response: z.object({
        disks: z.array(
          z.object({
            ...removalPlanSchema.shape.disks.element.shape,
            volume: removalPlanSchema.shape.disks.element.shape.volume.unwrap().omit({ path: true }).nullable()
          })
        )
      })
    },
    async ctx => {
      const { hostId, uuid } = refOf(ctx)
      return readMachineRemovalPlan(hostId, uuid)
    }
  ),
  machines.delete(
    machinePath,
    'Delete a virtual machine, with or without its disks',
    {
      assistant: { rule: 'vm.delete', name: 'vm.delete', losesData: true },
      description:
        'The machine, its snapshots and the disks that you choose are gone for good. The removal plan lists its disks. `failed` has the volumes that could not be deleted.',
      body: z.strictObject({
        disks: deleteMachineSchema.shape.volumes.describe(
          '`own` deletes the disks that no other machine and no template uses. A list deletes these volumes of the removal plan, and an empty one keeps every disk.'
        ),
        forceOff: deleteMachineSchema.shape.forceOff.default(false)
      }),
      response: z.object(deleteMachineResponseSchema.omit({ host: true }).shape)
    },
    async (ctx, { disks: volumes, forceOff }) =>
      resultOf(deleteVirtualMachineAction({ ...refOf(ctx), removal: { volumes, forceOff } }))
  ),
  readDetails(
    '/virtual-machine-owners',
    'List the accounts that can own virtual machines',
    {
      assistant: {
        rule: 'vm.read',
        name: 'vm.listOwners',
        short: ['id', 'name', 'username', 'canOwn'],
        administrator: true
      },
      description: 'For administrators.',
      query: ownersQuery,
      response: z.array(z.object({ id: z.string(), name: z.string(), username: z.string(), canOwn: z.boolean() }))
    },
    async ({ url }) => {
      const { search } = parseRouteQuery(url, ownersQuery, 'Invalid account filter.')
      return (await readMachineAccounts()).filter(({ name, username }) => hasText(search, name, username))
    }
  ),
  machines.post(
    `${machinePath}/owner`,
    'Give a virtual machine another owner, or none',
    {
      assistant: { rule: 'vm.setUp', name: 'vm.setOwner', administrator: true },
      description: 'For administrators. The account that had it can no longer see or use the machine.',
      body: z.strictObject({
        ownerUserId: accountIdSchema.nullable().describe('The id of an account, or null so that nobody owns it.')
      }),
      response: z.object(machineAnnotationSchema.shape)
    },
    async (ctx, { ownerUserId }) => {
      const ref = refOf(ctx)
      return resultOf(
        ownerUserId === null
          ? releaseVirtualMachineAction(ref)
          : assignVirtualMachineOwnerAction({ ...ref, ownerUserId })
      )
    }
  )
]
