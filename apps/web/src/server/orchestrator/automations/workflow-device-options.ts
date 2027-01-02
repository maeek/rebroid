import { runFailureOf } from '@rebroid/core/automation/run-failures'
import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { isLocalDockerHost } from '@/shared/model/platform/docker-host'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import { hasPermission, type PermissionMap } from '@/shared/permissions/permissions'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { mayUseTargetKind } from '@/shared/permissions/workflows'
import { listApplicationNames } from '../applications/application-gallery-query'
import { containerWorkspacesClient } from '../container-workspaces/client'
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

export const listExternalWorkflowDevices = async (user: WorkflowUser) => {
  if (!externalDevicesConfigured() || !hasPermission(user.permissions, 'devices:use-external')) return []
  if (!(await externalDevicesOn())) return []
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

const listContainerWorkspaces = async (user: WorkflowUser) => {
  if (!containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin).view) return []
  const { workspaces } = await readWhileOn(
    'feature.container-workspaces',
    () => containerWorkspacesClient.list({ userId: user.ownerUserId, scope: user.isPlatformAdmin ? 'all' : 'owner' }),
    { workspaces: [] }
  )
  return workspaces.filter(({ state }) => state !== 'removing')
}

/** The container workspaces the account can see: its own, or every one for an administrator. */
export const readVisibleContainerWorkspaces = (user: WorkflowUser) => orNull(listContainerWorkspaces(user))

type ContainerWorkspaceList = Awaited<ReturnType<typeof listContainerWorkspaces>>

/** Two workspaces from one template often share its name, so a name used twice takes the end of the id with it. */
const toWorkflowWorkspaces = (workspaces: ContainerWorkspaceList) => {
  const byName = Map.groupBy(workspaces, ({ name }) => name)
  return workspaces.map(({ id, name, color, image, template, ownerUserId }) => ({
    ownerUserId,
    description: template?.name ?? image.name,
    machine: {
      kind: 'container-workspace' as const,
      id,
      name: byName.get(name)?.length === 1 ? name : `${name} (${id.slice(-8)})`,
      imageId: image.id,
      color
    }
  }))
}

type MissingReason = NonNullable<MissingMachines['docker']>

/** Names the failures of the container list that the console can explain. */
const containersUnread = (message: string | undefined): MissingReason => {
  const reason = message !== undefined && runFailureOf(message)?.reason
  return reason === 'containersUnidentified' || reason === 'containerEngineAway' ? reason : 'failed'
}

type ContainerRead = { containers: WorkflowRunMachine[]; missing?: MissingReason }

/**
 * The containers that do not belong to Rebroid, for an administrator, and why there are none to choose from or why
 * those of Rebroid's own host are not among them.
 */
const readContainers = async (user: WorkflowUser, timeoutMs?: number): Promise<ContainerRead> => {
  if (!mayUseTargetKind(user, 'container')) return { containers: [], missing: 'notAllowed' }
  let listed: Awaited<ReturnType<typeof orchestratorPlatformClient.listWorkflowContainers>> | null
  try {
    listed = await readWhileOn(
      'feature.docker',
      () => orchestratorPlatformClient.listWorkflowContainers(timeoutMs),
      null
    )
  } catch (error) {
    unstable_rethrow(error)
    return { containers: [], missing: containersUnread(error instanceof Error ? error.message : undefined) }
  }
  if (!listed) return { containers: [], missing: 'dockerOff' }
  return {
    containers: toWorkflowContainers(listed.containers),
    ...(listed.failure !== null && { missing: containersUnread(listed.failure) })
  }
}

const noContainers: ContainerRead = { containers: [] }

type ListedContainers = Awaited<ReturnType<typeof orchestratorPlatformClient.listWorkflowContainers>>['containers']

/** Containers on two hosts can share a name, which then takes the host of an agent with it. */
const toWorkflowContainers = (containers: ListedContainers) => {
  const byName = Map.groupBy(containers, ({ name }) => name)
  return containers
    .toSorted((left, right) => left.name.localeCompare(right.name))
    .map(({ id, name, image, composeProject, hostId, hostName }) => ({
      kind: 'container' as const,
      ...(!isLocalDockerHost(hostId) && { hostId }),
      ...(hostName !== null && { hostName }),
      id: name,
      containerId: id,
      name: hostName !== null && (byName.get(name)?.length ?? 0) > 1 ? `${name} (${hostName})` : name,
      description: [hostName, image, composeProject].filter(Boolean).join(' · ')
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
        icon: machine.icon ?? machine.osIcon,
        color: machine.color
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

/** The machines other than devices: virtual machines, container workspaces, then containers of Docker. */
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
  const [virtualMachines, containerWorkspaces, containers] = await Promise.all([
    readVisibleVirtualMachines(user),
    readVisibleContainerWorkspaces(user),
    withContainers ? readContainers(user, patient ? undefined : pageReadTimeoutMs) : noContainers
  ])
  const machines = toWorkflowMachines(virtualMachines ?? noMachines)
  const workspaces = toWorkflowWorkspaces(containerWorkspaces ?? [])
  const { containers: named, missing } = containers
  return {
    named: [...[...machines, ...workspaces].map(({ machine }) => machine), ...named],
    choices: [
      ...runnableVirtualMachines(user, machines),
      ...workspaces
        .filter(({ ownerUserId }) => ownerUserId === user.ownerUserId)
        .map(({ machine, description }) => ({ ...machine, description })),
      ...named
    ],
    missing: {
      ...(!virtualMachines && { 'virtual-machine': 'failed' }),
      ...(!containerWorkspaces && { 'container-workspace': 'failed' }),
      ...(missing && { docker: missing })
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
