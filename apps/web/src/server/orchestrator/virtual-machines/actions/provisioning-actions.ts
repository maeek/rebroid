'use server'

import {
  createMachineFromTemplateSchema,
  createMachineSchema,
  deleteMachineSchema,
  importMachineSchema,
  saveMachineTemplateSchema
} from '@rebroid/core/virtual-machines/provisioning'
import { z } from 'zod'
import { serverAction } from '@/server/actions/server-action'
import { forbiddenError } from '@/server/auth/permission-errors'
import { routeResourceId } from '@/server/http/route-input'
import { assertVirtualMachineOwner } from '../assert-owner'
import { authorizeVirtualMachines, type VirtualMachineCaller } from '../caller'
import { machineProvisioningClient as client } from '../provisioning-client'
import { recipeInput } from '../recipe-input'

/** A new machine belongs to the account that makes it, unless another owner or none is given. */
const ownerOf = async (caller: VirtualMachineCaller, given: string | null | undefined) => {
  if (given === undefined) return caller.userId
  if (given !== null && given !== caller.userId) await assertVirtualMachineOwner(given)
  return given
}

const admin = () => authorizeVirtualMachines('admin')

/** Creates a machine from a recipe, or from the XML its preview made. Administrators only. */
export const createVirtualMachineAction = serverAction({
  access: admin,
  input: z.strictObject({ hostId: routeResourceId, machine: createMachineSchema.extend({ recipe: recipeInput }) }),
  run: async ({ hostId, machine }, { caller, maxOpenMachines }) => {
    const ownerUserId = await ownerOf(caller, machine.ownerUserId)
    return client.createMachine(caller, hostId, { ...machine, ownerUserId }, maxOpenMachines)
  },
  failure: 'Could not create the virtual machine.'
})

/** Creates a machine from a domain XML, as its import plan describes it. Administrators only. */
export const importVirtualMachineAction = serverAction({
  access: admin,
  input: z.strictObject({ hostId: routeResourceId, machine: importMachineSchema }),
  run: async ({ hostId, machine }, { caller, maxOpenMachines }) => {
    const ownerUserId = await ownerOf(caller, machine.ownerUserId)
    return client.importMachine(caller, hostId, { ...machine, ownerUserId }, maxOpenMachines)
  },
  failure: 'Could not create the virtual machine.'
})

/** Creates a machine the account owns from a template. Starting it right away takes the permission to start machines. */
export const createVirtualMachineFromTemplateAction = serverAction({
  access: () => authorizeVirtualMachines('create'),
  input: z.strictObject({ templateId: z.uuid(), machine: createMachineFromTemplateSchema }),
  run: async ({ templateId, machine }, { caller, abilities, maxOpenMachines }) => {
    if (machine.start && !abilities.start) {
      throw forbiddenError('You do not have permission to do that.', 'errors.forbidden')
    }
    return client.createFromTemplate(caller, templateId, machine, maxOpenMachines)
  },
  failure: 'Could not create the virtual machine.'
})

/** Adds a template, or replaces one when `id` is given. Administrators only. */
export const saveVirtualMachineTemplateAction = serverAction({
  access: admin,
  input: saveMachineTemplateSchema.extend({ recipe: recipeInput, id: z.uuid().nullable() }),
  run: ({ id, ...template }, { caller }) =>
    id === null ? client.createTemplate(caller, template) : client.updateTemplate(caller, id, template),
  failure: 'Could not save the template.'
})

export const deleteVirtualMachineTemplateAction = serverAction({
  access: admin,
  input: z.uuid(),
  run: (id, { caller }) => client.deleteTemplate(caller, id),
  failure: 'Could not delete the template.'
})

/** Deletes a machine and the chosen volumes. Disks that could not be deleted come back in `failed`. */
export const deleteVirtualMachineAction = serverAction({
  access: () => authorizeVirtualMachines('delete'),
  input: z.strictObject({ hostId: routeResourceId, uuid: z.uuid(), removal: deleteMachineSchema }),
  run: ({ hostId, uuid, removal }, { caller }) => client.deleteMachine(caller, hostId, uuid, removal),
  failure: 'Could not delete the virtual machine.'
})
