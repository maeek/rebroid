import { previewMachineXmlSchema } from '@rebroid/core/virtual-machines/provisioning'
import 'server-only'
import { z } from 'zod'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from './caller'
import { machineProvisioningClient as client } from './provisioning-client'
import { recipeInput } from './recipe-input'

const hostId = (value: string) => parseRouteInput(routeResourceId, value, 'Invalid host.')
const machineUuid = (value: string) => parseRouteInput(z.uuid(), value, 'Invalid machine.')
const previewInput = previewMachineXmlSchema.extend({ recipe: recipeInput })

/** What a host offers a new machine. Administrators only. */
export const readCreationOptions = async (hostIdParam: string, signal?: AbortSignal) => {
  const { caller } = await authorizeVirtualMachines('admin')
  return client.getCreationOptions(caller, hostId(hostIdParam), signal)
}

/** The domain XML a recipe makes, to read or edit before creating. Administrators only. */
export const previewNewMachineXml = async (hostIdParam: string, body: unknown) => {
  const { caller } = await authorizeVirtualMachines('admin')
  const input = parseRouteInput(previewInput, body, 'Invalid machine.')
  return client.previewXml(caller, hostId(hostIdParam), input.name, input.recipe)
}

/** The templates the account may use: every one for administrators, the enabled ones for creators. */
export const readMachineTemplates = async (signal?: AbortSignal) => {
  const { caller } = await authorizeVirtualMachines('create')
  return client.listTemplates(caller, signal)
}

export const readMachineTemplate = async (id: string) => {
  const { caller } = await authorizeVirtualMachines('create')
  return client.getTemplate(caller, parseRouteInput(z.uuid(), id, 'Invalid template.'))
}

/** The machine's disks and which of them the account may delete with it. */
export const readMachineRemovalPlan = async (hostIdParam: string, uuidParam: string) => {
  const { caller } = await authorizeVirtualMachines('delete')
  return client.getRemovalPlan(caller, hostId(hostIdParam), machineUuid(uuidParam))
}
