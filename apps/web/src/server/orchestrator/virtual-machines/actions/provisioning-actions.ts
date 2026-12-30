'use server'

import {
  createMachineFromTemplateSchema,
  createMachineSchema,
  deleteMachineSchema,
  importMachineSchema,
  saveMachineTemplateSchema
} from '@rebroid/core/virtual-machines/provisioning'
import { z } from 'zod'
import { runSafeAction } from '@/server/actions/safe-action'
import { parseActionInput } from '@/server/actions/validated-action'
import { forbiddenError } from '@/server/auth/permission-errors'
import { routeResourceId } from '@/server/http/route-input'
import { assertVirtualMachineOwner } from '../assert-owner'
import { authorizeVirtualMachines, type VirtualMachineCaller } from '../caller'
import { machineProvisioningClient as client } from '../provisioning-client'
import { recipeInput } from '../recipe-input'
import type {
  VirtualMachineCreateFromTemplateInput,
  VirtualMachineCreateInput,
  VirtualMachineCreateResponse,
  VirtualMachineDeleteInput,
  VirtualMachineDeleteResult,
  VirtualMachineImportInput,
  VirtualMachineTemplate,
  VirtualMachineTemplateInput
} from '@/shared/contracts/virtual-machines'

const createInput = z.strictObject({
  hostId: routeResourceId,
  machine: createMachineSchema.extend({ recipe: recipeInput })
})
const importInput = z.strictObject({ hostId: routeResourceId, machine: importMachineSchema })
const fromTemplateInput = z.strictObject({ templateId: z.uuid(), machine: createMachineFromTemplateSchema })
const templateInput = saveMachineTemplateSchema.extend({ recipe: recipeInput })
const deleteInput = z.strictObject({ hostId: routeResourceId, uuid: z.uuid(), removal: deleteMachineSchema })

/** A new machine belongs to the account that makes it, unless another owner or none is given. */
const ownerOf = async (caller: VirtualMachineCaller, given: string | null | undefined) => {
  if (given === undefined) return caller.userId
  if (given !== null && given !== caller.userId) await assertVirtualMachineOwner(given)
  return given
}

/** Creates a machine from a recipe, or from the XML its preview made. Administrators only. */
export const createVirtualMachineAction = async (hostId: string, machine: VirtualMachineCreateInput) =>
  runSafeAction<VirtualMachineCreateResponse>(
    async () => {
      const { caller, maxOpenMachines } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(createInput, { hostId, machine })
      const ownerUserId = await ownerOf(caller, input.machine.ownerUserId)
      return client.createMachine(caller, input.hostId, { ...input.machine, ownerUserId }, maxOpenMachines)
    },
    { fallbackMessage: 'Could not create the virtual machine.' }
  )

/** Creates a machine from a domain XML, as its import plan describes it. Administrators only. */
export const importVirtualMachineAction = async (hostId: string, machine: VirtualMachineImportInput) =>
  runSafeAction<VirtualMachineCreateResponse>(
    async () => {
      const { caller, maxOpenMachines } = await authorizeVirtualMachines('admin')
      const input = parseActionInput(importInput, { hostId, machine })
      const ownerUserId = await ownerOf(caller, input.machine.ownerUserId)
      return client.importMachine(caller, input.hostId, { ...input.machine, ownerUserId }, maxOpenMachines)
    },
    { fallbackMessage: 'Could not create the virtual machine.' }
  )

/** Creates a machine the account owns from a template. Starting it right away takes the permission to start machines. */
export const createVirtualMachineFromTemplateAction = async (
  templateId: string,
  machine: VirtualMachineCreateFromTemplateInput
) =>
  runSafeAction<VirtualMachineCreateResponse>(
    async () => {
      const { caller, abilities, maxOpenMachines } = await authorizeVirtualMachines('create')
      const input = parseActionInput(fromTemplateInput, { templateId, machine })
      if (input.machine.start && !abilities.start) {
        throw forbiddenError('You do not have permission to do that.', 'errors.forbidden')
      }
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
