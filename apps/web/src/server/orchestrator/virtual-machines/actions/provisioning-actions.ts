'use server'

import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { routeResourceId } from '@/server/http/route-input'
import { machineMetadataLimits } from '@/shared/model/virtual-machines/machine-metadata-limits'
import { authorizeVirtualMachines } from '../caller'
import { machineProvisioningClient as client } from '../provisioning-client'
import { machineNameInput, recipeInput } from '../recipe-input'
import type {
  VirtualMachineCreateInput,
  VirtualMachineCreateResponse,
  VirtualMachineDeleteInput,
  VirtualMachineDeleteResult,
  VirtualMachineTemplate,
  VirtualMachineTemplateInput
} from '@/shared/contracts/virtual-machines'

const displayName = z.string().trim().min(1).max(machineMetadataLimits.maxDisplayNameLength)

const createInput = z.strictObject({
  hostId: routeResourceId,
  machine: z.strictObject({
    name: machineNameInput,
    displayName: displayName.nullable().optional(),
    ownerUserId: z.string().min(1).max(200).nullable().optional(),
    recipe: recipeInput,
    xml: z.string().min(1).max(1_000_000).nullable().optional(),
    start: z.boolean()
  })
})

const fromTemplateInput = z.strictObject({
  templateId: z.uuid(),
  machine: z.strictObject({ displayName: displayName.nullable().optional(), start: z.boolean() })
})

const templateInput = z.strictObject({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(500),
  hostId: routeResourceId,
  recipe: recipeInput,
  maxPerUser: z.int().min(1).max(1000).nullable(),
  enabled: z.boolean()
})

const deleteInput = z.strictObject({
  hostId: routeResourceId,
  uuid: z.uuid(),
  removal: z.strictObject({
    volumes: z.array(z.strictObject({ poolUuid: z.uuid(), volume: z.string().min(1).max(255) })).max(64),
    forceOff: z.boolean()
  })
})

/** Creates a machine from a recipe, or from the XML its preview made. Administrators only. */
export const createVirtualMachineAction = async (hostId: string, machine: VirtualMachineCreateInput) =>
  runSafeAction<VirtualMachineCreateResponse>(
    async () => {
      const { caller, maxOpenMachines } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(createInput, { hostId, machine })
      return client.createMachine(caller, input.hostId, input.machine, maxOpenMachines)
    },
    { fallbackMessage: 'Could not create the virtual machine.' }
  )

/** Creates a machine the account owns from a template. */
export const createVirtualMachineFromTemplateAction = async (
  templateId: string,
  machine: { displayName?: string | null; start: boolean }
) =>
  runSafeAction<VirtualMachineCreateResponse>(
    async () => {
      const { caller, maxOpenMachines } = await authorizeVirtualMachines('create')
      const input = parseActionInput(fromTemplateInput, { templateId, machine })
      return client.createFromTemplate(caller, input.templateId, input.machine, maxOpenMachines)
    },
    { fallbackMessage: 'Could not create the virtual machine.' }
  )

/** Adds a template, or replaces one when `id` is given. Administrators only. */
export const saveVirtualMachineTemplateAction = async (id: string | null, template: VirtualMachineTemplateInput) =>
  runSafeAction<VirtualMachineTemplate>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(templateInput, template)
      if (id === null) return client.createTemplate(caller, input)
      return client.updateTemplate(caller, parseActionInput(z.uuid(), id), input)
    },
    { fallbackMessage: 'Could not save the template.' }
  )

export const deleteVirtualMachineTemplateAction = async (id: string) =>
  runSafeAction<null>(
    async () => {
      const { caller } = await authorizeVirtualMachines('admin')
      await client.deleteTemplate(caller, parseActionInput(z.uuid(), id))
      return null
    },
    { fallbackMessage: 'Could not delete the template.' }
  )

/** Deletes a machine and the chosen volumes. Disks that could not be deleted come back in `failed`. */
export const deleteVirtualMachineAction = async (hostId: string, uuid: string, removal: VirtualMachineDeleteInput) =>
  runSafeAction<VirtualMachineDeleteResult>(
    async () => {
      const { caller } = await authorizeVirtualMachines('delete')
      const input = parseActionInput(deleteInput, { hostId, uuid, removal })
      return client.deleteMachine(caller, input.hostId, input.uuid, input.removal)
    },
    { fallbackMessage: 'Could not delete the virtual machine.' }
  )
