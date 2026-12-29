import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { containerEngineHostId, containerWorkspaceHostId } from '@rebroid/core/automation/target-capabilities'
import { mayUseTargetKind, type WorkflowAccount } from '@/shared/permissions/workflows'
import type { AutomationRun, WorkflowMachine, WorkflowMachineRef } from '@/shared/contracts/automation'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { FeatureCheck } from '@/shared/navigation/area'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

type RunTarget = Pick<AutomationRun, 'targetKind' | 'targetDeviceId' | 'targetHostId' | 'targetContainerId'>

type MachineFilter = { targetDeviceId?: string; targetHostId?: string }

/** The machine a run is on. */
export const runMachine = (run: RunTarget): WorkflowMachineRef => {
  const { targetKind: kind, targetDeviceId: id, targetHostId, targetContainerId } = run
  if (kind === 'virtual-machine') return { kind, hostId: targetHostId ?? '', id }
  if (kind === 'container') return { kind, id, containerId: targetContainerId }
  return { kind, id }
}

/** One text per machine. A UUID is only unique on its host, so a virtual machine's names both. */
export const workflowMachineKey = (machine: WorkflowMachineRef) =>
  machine.kind === 'virtual-machine'
    ? `${machine.kind}:${machine.hostId}:${machine.id}`
    : `${machine.kind}:${machine.id}`

type DeviceKind = { kind: 'managed' | 'external' }

/** A device has a profile, start options and a screen, which no other machine has. */
export const isDevice = <Machine extends WorkflowMachineRef>(
  machine: Machine
): machine is Extract<Machine, DeviceKind> => machine.kind === 'managed' || machine.kind === 'external'

/** The machine as schedules and run requests name it. */
export function machineTarget(
  machine: Exclude<WorkflowMachineRef, DeviceKind>
): Exclude<WorkflowTargetRef, { kind: 'device' }>
export function machineTarget(machine: WorkflowMachineRef): WorkflowTargetRef
export function machineTarget(machine: WorkflowMachineRef): WorkflowTargetRef {
  const { kind, id } = machine
  if (kind === 'virtual-machine') return { kind, hostId: machine.hostId, uuid: id }
  if (kind === 'container-workspace') return { kind, id }
  if (kind === 'container') return { kind, name: id, ...(machine.containerId && { id: machine.containerId }) }
  return { kind: 'device', id }
}

/** What names a target that is not among the machines an account can see. */
export const workflowTargetId = (target: WorkflowTargetRef) => {
  if (target.kind === 'virtual-machine') return target.uuid
  return target.kind === 'container' ? target.name : target.id
}

/** One text per target. A schedule does not say whether its device is managed or external. */
export const workflowTargetKey = (target: WorkflowTargetRef) =>
  target.kind === 'virtual-machine'
    ? `${target.kind}:${target.hostId}:${target.uuid}`
    : `${target.kind}:${workflowTargetId(target)}`

/** The machines by the target that a schedule names them with. */
export const machinesByTarget = <Machine extends WorkflowMachineRef>(machines: readonly Machine[]) =>
  new Map(machines.map(machine => [workflowTargetKey(machineTarget(machine)), machine]))

/** The machine a list is filtered by, as its address names it. An id without a host is a device's. */
export const filteredTarget = ({ targetDeviceId, targetHostId }: MachineFilter): WorkflowTargetRef | null => {
  if (!targetDeviceId) return null
  if (!targetHostId) return { kind: 'device', id: targetDeviceId }
  if (targetHostId === containerEngineHostId) return { kind: 'container', name: targetDeviceId }
  if (targetHostId === containerWorkspaceHostId) return { kind: 'container-workspace', id: targetDeviceId }
  return { kind: 'virtual-machine', hostId: targetHostId, uuid: targetDeviceId }
}

const filterHostId = (machine: WorkflowMachineRef) => {
  if (machine.kind === 'virtual-machine') return machine.hostId
  if (machine.kind === 'container-workspace') return containerWorkspaceHostId
  return machine.kind === 'container' ? containerEngineHostId : undefined
}

/** What filters a list by a machine, or by none. */
export const machineFilter = (machine?: WorkflowMachineRef): MachineFilter => ({
  targetDeviceId: machine?.id,
  targetHostId: machine && filterHostId(machine)
})

/** The machine of a run. A container that another one replaced under its name is not it. */
export const machineOfRun = (byKey: ReadonlyMap<string, WorkflowMachine>, run: RunTarget) => {
  const machine = byKey.get(workflowMachineKey(runMachine(run)))
  const replaced =
    machine?.kind === 'container' && run.targetContainerId && machine.containerId !== run.targetContainerId
  return replaced ? undefined : machine
}

/** Finds the machine of a run among those an account can see. */
export const workflowMachineLookup = (machines: readonly WorkflowMachine[]) => {
  const byKey = new Map(machines.map(machine => [workflowMachineKey(machine), machine]))
  return {
    byKey,
    of: (run: RunTarget) => machineOfRun(byKey, run),
    /** The name of a run's machine, or its id once the account cannot see it. */
    nameOf: (run: RunTarget) => byKey.get(workflowMachineKey(runMachine(run)))?.name ?? run.targetDeviceId
  }
}

/** The kinds of machine that run workflows, in the order they are offered: what turns each on, and its type. */
export const workflowMachineKinds: Record<
  WorkflowMachine['kind'],
  { feature: FeatureFlagKey; type: WorkflowMachineType }
> = {
  managed: { feature: 'feature.android', type: 'android' },
  external: { feature: 'feature.external-devices', type: 'android' },
  container: { feature: 'feature.docker', type: 'docker' },
  'virtual-machine': { feature: 'feature.virtual-machines', type: 'virtual-machine' },
  'container-workspace': { feature: 'feature.container-workspaces', type: 'container-workspace' }
}

/** What the texts call a type where they choose words by it. A word there cannot have a hyphen. */
export const machineTypeWord = (type: WorkflowMachineType) => (type === 'container-workspace' ? 'workspace' : type)

/** The types an account can give a workflow: with a kind of machine that is on and that it may use. Android when none is. */
export const availableTypes = (account: WorkflowAccount, enabled: FeatureCheck): WorkflowMachineType[] => {
  const types = Object.values(workflowMachineKinds)
    .filter(({ feature, type }) => enabled(feature) && mayUseTargetKind(account, machineTypeTargets[type]))
    .map(({ type }) => type)
  return types.length ? [...new Set(types)] : ['android']
}

/** The type for a new workflow: the requested one, or the only one there is. Undefined when there are several to ask about. */
export const newWorkflowType = (types: readonly WorkflowMachineType[], requested: string | null | undefined) =>
  types.length > 1 ? types.find(type => type === requested) : (types[0] ?? 'android')

type TypedWorkflow = { machineInputs: readonly { type: WorkflowMachineType }[] }

/** The type of machine a workflow is for. */
export const workflowMachineType = ({ machineInputs }: TypedWorkflow) => machineInputs[0].type

/** A device's own pages run workflows for Android only. */
export const isAndroidWorkflow = (workflow: TypedWorkflow) => workflowMachineType(workflow) === 'android'
