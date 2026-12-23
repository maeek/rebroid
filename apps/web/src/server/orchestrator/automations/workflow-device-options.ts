import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { mayUseTargetKind } from '@/shared/permissions/workflows'
import { listApplicationNames } from '../applications/application-gallery-query'
import { externalDeviceClient } from '../external-devices/client'
import { externalDevicesConfigured } from '../external-devices/configured'
import { readWhileOn } from '../features'
import { orchestratorPlatformClient } from '../platform/client'
import { orchestratorVirtualMachinesClient } from '../virtual-machines/client'
import type { WorkflowMachine, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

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

/** Null when the read fails, so that what lists several kinds of machine still answers with the others. */
const orNull = async <Result>(read: Promise<Result>) => {
  try {
    return await read
  } catch (error) {
    unstable_rethrow(error)
    return null
  }
}

const listVirtualMachines = async (user: WorkflowUser): Promise<VirtualMachineList> => {
  if (!virtualMachineAbilities(user.permissions, user.isPlatformAdmin).view) return noMachines
  return readWhileOn(
    'feature.virtual-machines',
    () =>
      orchestratorVirtualMachinesClient.listMachines({
        userId: user.ownerUserId,
        scope: user.isPlatformAdmin ? 'all' : 'owner'
      }),
    noMachines
  )
}

/** The virtual machines the account can see: its own, or every one for an administrator, also without an owner. */
export const readVisibleVirtualMachines = (user: WorkflowUser) => orNull(listVirtualMachines(user))

/** The containers that do not belong to Rebroid, for an administrator. */
const readContainers = async (user: WorkflowUser, timeoutMs?: number): Promise<WorkflowRunMachine[]> => {
  if (!mayUseTargetKind(user, 'container')) return []
  const containers = await readWhileOn(
    'feature.docker',
    () => orchestratorPlatformClient.listWorkflowContainers(timeoutMs),
    []
  )
  return containers
    .toSorted((left, right) => left.name.localeCompare(right.name))
    .map(({ id, name, image, composeProject }) => ({
      kind: 'container',
      id: name,
      containerId: id,
      name,
      description: [image, composeProject].filter(Boolean).join(' · ')
    }))
}

const toWorkflowMachine = (machine: VirtualMachineList['machines'][number], hosts: VirtualMachineList['hosts']) => ({
  kind: 'virtual-machine' as const,
  hostId: machine.hostId,
  hostName: hosts.find(host => host.hostId === machine.hostId)?.name,
  id: machine.uuid,
  name: virtualMachineName(machine),
  icon: machine.icon ?? machine.osIcon
})

/** The virtual machines of the account to choose from and, for an administrator, those that nobody owns yet, last. */
const runnableVirtualMachines = (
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

type HostedMachines = {
  /** What a run or a schedule can name. A virtual machine that lost its owner is still what they have. */
  named: WorkflowMachine[]
  /** What a run or a schedule can choose. */
  choices: WorkflowRunMachine[]
  /** The types whose machines could not be read. */
  unreadTypes: WorkflowMachineType[]
}

// A page does not wait longer for the names of containers when the engine is silent.
const pageReadTimeoutMs = 3_000

/** The machines other than devices: virtual machines, then containers. */
export const readHostedMachines = async (
  user: WorkflowUser,
  {
    patient = false
  }: { /** Waits as long as the engine may take, for a picker that shows its progress. */ patient?: boolean } = {}
): Promise<HostedMachines> => {
  const [virtualMachines, containers] = await Promise.all([
    readVisibleVirtualMachines(user),
    orNull(readContainers(user, patient ? undefined : pageReadTimeoutMs))
  ])
  const { hosts, machines } = virtualMachines ?? noMachines
  return {
    named: [...machines.map(machine => toWorkflowMachine(machine, hosts)), ...(containers ?? [])],
    choices: [...runnableVirtualMachines(user, { hosts, machines }), ...(containers ?? [])],
    unreadTypes: [
      ...(virtualMachines ? [] : (['virtual-machine'] as const)),
      ...(containers ? [] : (['docker'] as const))
    ]
  }
}

/** Every machine that a run or a schedule of the account can name, by kind. Those that are not devices are left out when they cannot be read. */
export const listWorkflowMachines = async (user: WorkflowUser): Promise<WorkflowMachine[]> => {
  const [applications, external, hosted] = await Promise.all([
    listApplicationNames(user),
    listExternalWorkflowDevices(user),
    readHostedMachines(user)
  ])
  return [
    ...applications.map(app => ({ ...app, kind: 'managed' as const })),
    ...external.map(({ id, name }) => ({ id, name, kind: 'external' as const })),
    ...hosted.named
  ]
}
