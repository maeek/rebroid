import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { listApplicationNames } from '../applications/application-gallery-query'
import { externalDeviceClient } from '../external-devices/client'
import { externalDevicesConfigured } from '../external-devices/configured'
import { readWhileOn } from '../features'
import { orchestratorVirtualMachinesClient } from '../virtual-machines/client'
import type { WorkflowMachine } from '@/shared/contracts/automation'
import type { MachineKindId } from '@/shared/model/machines/machine-kinds'

type VirtualMachineList = Awaited<ReturnType<typeof orchestratorVirtualMachinesClient.listMachines>>
type WorkflowUser = Parameters<typeof listApplicationNames>[0] & { permissions: PermissionMap }

const externalDevicesOn = () =>
  readWhileOn('feature.android', async () => (await externalDeviceClient.availability()).enabled, false)

export const listExternalWorkflowDevices = async (user: WorkflowUser, includeDisabled = false) => {
  if (!externalDevicesConfigured() || !hasPermission(user.permissions, 'devices:use-external')) return []
  if (!includeDisabled && !(await externalDevicesOn())) return []
  const devices = await externalDeviceClient.list({ userId: user.ownerUserId, administrator: user.isPlatformAdmin })
  return devices.filter(device => device.ownerUserId === user.ownerUserId)
}

const noMachines: VirtualMachineList = { hosts: [], machines: [] }

/**
 * The virtual machines the account can see: its own, or every one for an administrator, also without an owner.
 * Null when they cannot be read, so that what lists them beside devices still answers with the devices.
 */
export const readVisibleVirtualMachines = async (user: WorkflowUser): Promise<VirtualMachineList | null> => {
  if (!virtualMachineAbilities(user.permissions, user.isPlatformAdmin).view) return noMachines
  try {
    return await readWhileOn(
      'feature.virtual-machines',
      () =>
        orchestratorVirtualMachinesClient.listMachines({
          userId: user.ownerUserId,
          scope: user.isPlatformAdmin ? 'all' : 'owner'
        }),
      noMachines
    )
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}

const readMachines: Record<MachineKindId, (user: WorkflowUser) => Promise<WorkflowMachine[]>> = {
  android: async user => (await listApplicationNames(user)).map(app => ({ ...app, kind: 'managed' })),
  external: async user =>
    (await listExternalWorkflowDevices(user)).map(({ id, name }) => ({ id, name, kind: 'external' })),
  'virtual-machine': async user =>
    ((await readVisibleVirtualMachines(user)) ?? noMachines).machines
      .filter(machine => machine.ownerUserId !== null)
      .map(machine => ({
        kind: 'virtual-machine',
        hostId: machine.hostId,
        id: machine.uuid,
        name: virtualMachineName(machine),
        icon: machine.icon ?? machine.osIcon
      }))
}

/** The machines that schedules, webhooks and shortcuts run on. */
export const listWorkflowDevices = async (user: WorkflowUser) =>
  (await Promise.all([readMachines.android(user), readMachines.external(user)])).flat()

/** Every machine that a run of the account can name, by kind. Virtual machines that cannot be read are left out. */
export const listWorkflowMachines = async (user: WorkflowUser) =>
  (await Promise.all(Object.values(readMachines).map(read => read(user)))).flat()
