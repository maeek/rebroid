import { planMachineImportSchema, previewMachineXmlSchema } from '@rebroid/core/virtual-machines/provisioning'
import 'server-only'
import { z } from 'zod'
import { parseRouteInput, routeResourceId } from '@/server/http/route-input'
import { authorizeVirtualMachines } from './caller'
import { machineProvisioningClient as client } from './provisioning-client'
import { recipeInput } from './recipe-input'
import type { VirtualMachineRemovalPlan } from '@/shared/contracts/virtual-machines'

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

/** What a domain XML becomes on a host, before anything is created. Administrators only. */
export const planVirtualMachineImport = async (hostIdParam: string, body: unknown, signal?: AbortSignal) => {
  const { caller } = await authorizeVirtualMachines('admin')
  const { xml } = parseRouteInput(planMachineImportSchema, body, 'Invalid machine.')
  return client.planImport(caller, hostId(hostIdParam), xml, signal)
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

/**
 * The machine's disks and which of them the account may delete with it. Where they are on the host is part of the
 * answer only for accounts that may view backend details.
 */
export const readMachineRemovalPlan = async (
  hostIdParam: string,
  uuidParam: string
): Promise<VirtualMachineRemovalPlan> => {
  const { caller, abilities } = await authorizeVirtualMachines('delete')
  const { disks } = await client.getRemovalPlan(caller, hostId(hostIdParam), machineUuid(uuidParam))
  return {
    disks: disks.map(({ volume, source, ...disk }) => ({
      ...disk,
      volume: volume && {
        poolUuid: volume.poolUuid,
        poolName: volume.poolName,
        name: volume.name,
        capacityBytes: volume.capacityBytes
      },
      source: abilities.viewBackendDetails ? source : null
    }))
  }
}
