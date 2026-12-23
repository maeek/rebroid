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
import type { WorkflowMachine, WorkflowRunMachine } from '@/shared/contracts/automation'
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

const toWorkflowMachine = (machine: VirtualMachineList['machines'][number], hosts: VirtualMachineList['hosts']) => ({
  kind: 'virtual-machine' as const,
  hostId: machine.hostId,
  hostName: hosts.find(host => host.hostId === machine.hostId)?.name,
  id: machine.uuid,
  name: virtualMachineName(machine),
  icon: machine.icon ?? machine.osIcon
})

/** The virtual machines that a run or a schedule can name: every visible one with an owner. */
export const ownedVirtualMachines = ({ hosts, machines }: VirtualMachineList): WorkflowMachine[] =>
  machines.filter(machine => machine.ownerUserId !== null).map(machine => toWorkflowMachine(machine, hosts))

/** The virtual machines of the account to choose from and, for an administrator, those that nobody owns yet, last. */
export const runnableVirtualMachines = (
  user: Pick<WorkflowUser, 'ownerUserId' | 'isPlatformAdmin'>,
  { hosts, machines }: VirtualMachineList
): WorkflowRunMachine[] => {
  const offer = (unowned: boolean) =>
    machines
      .filter(({ ownerUserId }) => ownerUserId === (unowned ? null : user.ownerUserId))
      .map(machine => {
        const named = toWorkflowMachine(machine, hosts)
        return { ...named, description: named.hostName ?? named.hostId, ...(unowned && { unowned }) }
      })
  return [...offer(false), ...(user.isPlatformAdmin ? offer(true) : [])]
}

const readMachines: Record<MachineKindId, (user: WorkflowUser) => Promise<WorkflowMachine[]>> = {
  android: async user => (await listApplicationNames(user)).map(app => ({ ...app, kind: 'managed' })),
  external: async user =>
    (await listExternalWorkflowDevices(user)).map(({ id, name }) => ({ id, name, kind: 'external' })),
  'virtual-machine': async user => ownedVirtualMachines((await readVisibleVirtualMachines(user)) ?? noMachines)
}

/** Every machine that a run or a schedule of the account can name, by kind. Virtual machines that cannot be read are left out. */
export const listWorkflowMachines = async (user: WorkflowUser) =>
  (await Promise.all(Object.values(readMachines).map(read => read(user)))).flat()
