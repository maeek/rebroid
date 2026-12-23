import { containerFailure } from '@rebroid/core/automation/container-failures'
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
import type { MissingMachines, WorkflowMachine, WorkflowRunMachine } from '@/shared/contracts/automation'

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

type MissingReason = NonNullable<MissingMachines['docker']>

/** Names the failures of the container list that the console can explain. */
const containersUnread = (error: unknown): MissingReason => {
  const reason = error instanceof Error && containerFailure(error.message)?.reason
  return reason === 'unidentified' || reason === 'engineAway' ? reason : 'failed'
}

/** The containers that do not belong to Rebroid, for an administrator, or why there are none to choose from. */
const readContainers = async (
  user: WorkflowUser,
  timeoutMs?: number
): Promise<WorkflowRunMachine[] | MissingReason> => {
  if (!mayUseTargetKind(user, 'container')) return 'notAllowed'
  let containers: Awaited<ReturnType<typeof orchestratorPlatformClient.listWorkflowContainers>> | null
  try {
    containers = await readWhileOn(
      'feature.docker',
      () => orchestratorPlatformClient.listWorkflowContainers(timeoutMs),
      null
    )
  } catch (error) {
    unstable_rethrow(error)
    return containersUnread(error)
  }
  if (!containers) return 'dockerOff'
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

/** Machines on two hosts can share a name, which then takes the host with it. */
const toWorkflowMachines = ({ hosts, machines }: VirtualMachineList) => {
  const hostNames = new Map(hosts.map(host => [host.hostId, host.name]))
  const uses = new Map<string, number>()
  for (const machine of machines) {
    const name = virtualMachineName(machine)
    uses.set(name, (uses.get(name) ?? 0) + 1)
  }
  return machines.map(machine => {
    const { hostId, uuid, ownerUserId } = machine
    const hostName = hostNames.get(hostId)
    const name = virtualMachineName(machine)
    return {
      ownerUserId,
      machine: {
        kind: 'virtual-machine' as const,
        hostId,
        hostName,
        id: uuid,
        name: uses.get(name) === 1 ? name : `${name} (${hostName ?? hostId})`,
        icon: machine.icon ?? machine.osIcon
      }
    }
  })
}

/** The virtual machines of the account to choose from and, for an administrator, those that nobody owns yet, last. */
const runnableVirtualMachines = (
  user: Pick<WorkflowUser, 'ownerUserId' | 'isPlatformAdmin'>,
  machines: ReturnType<typeof toWorkflowMachines>
): WorkflowRunMachine[] => {
  const offer = (unowned: boolean) =>
    machines
      .filter(({ ownerUserId }) => ownerUserId === (unowned ? null : user.ownerUserId))
      .map(({ machine }) => ({
        ...machine,
        description: machine.hostName ?? machine.hostId,
        ...(unowned && { unowned })
      }))
  return [...offer(false), ...(user.isPlatformAdmin ? offer(true) : [])]
}

type HostedMachines = {
  /** What a run or a schedule can name. A virtual machine that lost its owner is still what they have. */
  named: WorkflowMachine[]
  /** What a run or a schedule can choose. */
  choices: WorkflowRunMachine[]
  missing: MissingMachines
}

// A page does not wait longer for the names of containers when the engine is silent.
const pageReadTimeoutMs = 3_000

/** The machines other than devices: virtual machines, then containers. */
export const readHostedMachines = async (
  user: WorkflowUser,
  {
    patient = false,
    containers: withContainers = true
  }: {
    /** Waits as long as the engine may take, for a picker that shows its progress. */
    patient?: boolean
    containers?: boolean
  } = {}
): Promise<HostedMachines> => {
  const [virtualMachines, containers] = await Promise.all([
    readVisibleVirtualMachines(user),
    withContainers ? readContainers(user, patient ? undefined : pageReadTimeoutMs) : []
  ])
  const machines = toWorkflowMachines(virtualMachines ?? noMachines)
  const isMissing = typeof containers === 'string'
  const named = isMissing ? [] : containers
  return {
    named: [...machines.map(({ machine }) => machine), ...named],
    choices: [...runnableVirtualMachines(user, machines), ...named],
    missing: {
      ...(!virtualMachines && { 'virtual-machine': 'failed' }),
      ...(isMissing && { docker: containers })
    }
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
