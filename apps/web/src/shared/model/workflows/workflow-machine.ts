import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { managedKindTargets, type ManagedKind } from '@rebroid/core/automation/management/action'
import {
  deviceHostId,
  storedTargetColumns,
  storedTargetOf,
  targetIdOf,
  targetKindOnHost
} from '@rebroid/core/automation/stored-target'
import { mayUseTargetKind, type WorkflowAccount } from '@/shared/permissions/workflows'
import type { AutomationRun, WorkflowMachine, WorkflowMachineRef } from '@/shared/contracts/automation'
import type { FeatureFlagKey } from '@/shared/contracts/feature-flags'
import type { FeatureCheck } from '@/shared/navigation/area'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/** The kinds of object that are machines of a type. Android has those that Rebroid runs and connected phones. */
export const kindsOfType = (type: WorkflowMachineType): MachineKind[] =>
  machineKinds.filter(kind => managedKindTargets[kind] === machineTypeTargets[type])

/** Every kind of object that is a machine. */
export const machineKinds = [
  'android-device',
  'connected-phone',
  'virtual-machine',
  'container-workspace',
  'container'
] as const satisfies readonly ManagedKind[]
export type MachineKind = (typeof machineKinds)[number]

type RunTarget = Pick<AutomationRun, 'targetKind' | 'targetDeviceId' | 'targetHostId' | 'targetContainerId'>

type MachineFilter = { targetDeviceId?: string; targetHostId?: string }

type MachineTarget = RunTarget & { targetKind: WorkflowMachineRef['kind']; targetDeviceId: string }

/** The machine a run is on. Null for a run without one. */
export function runMachine(run: MachineTarget): WorkflowMachineRef
export function runMachine(run: RunTarget): WorkflowMachineRef | null
export function runMachine(run: RunTarget): WorkflowMachineRef | null {
  const { targetKind: kind, targetDeviceId: id, targetHostId, targetContainerId } = run
  if (!kind || id === undefined) return null
  if (kind === 'virtual-machine') return { kind, hostId: targetHostId ?? '', id }
  if (kind === 'container') return { kind, ...dockerHost(targetHostId), id, containerId: targetContainerId }
  return { kind, id }
}

/** Left out for a container on Rebroid's own host. */
const dockerHost = (hostId: string | undefined) => (hostId === undefined ? {} : { hostId })

/** A UUID and the name of a container are only unique on their host. */
const keyOf = (kind: string, hostId: string | undefined, id: string) =>
  hostId === undefined ? `${kind}:${id}` : `${kind}:${hostId}:${id}`

/** One text per machine, with its host where it has one of its own. */
export const workflowMachineKey = (machine: WorkflowMachineRef) =>
  keyOf(machine.kind, 'hostId' in machine ? machine.hostId : undefined, machine.id)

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
  if (kind === 'container')
    return {
      kind,
      ...dockerHost(machine.hostId),
      name: id,
      ...(machine.containerId && { id: machine.containerId })
    }
  return { kind: 'device', id }
}

/** One text per target. A schedule does not say whether its device is managed or external. */
export const workflowTargetKey = (target: WorkflowTargetRef) =>
  keyOf(target.kind, 'hostId' in target ? target.hostId : undefined, targetIdOf(target))

/** The machines by the target that a schedule names them with. */
export const machinesByTarget = <Machine extends WorkflowMachineRef>(machines: readonly Machine[]) =>
  new Map(machines.map(machine => [workflowTargetKey(machineTarget(machine)), machine]))

/** The machine a list is filtered by, as its address names it. An id without a host is a device's. */
export const filteredTarget = ({ targetDeviceId, targetHostId }: MachineFilter): WorkflowTargetRef | null => {
  if (!targetDeviceId) return null
  const hostId = targetHostId ?? deviceHostId
  const targetKind = targetKindOnHost(hostId)
  return targetKind === undefined ? null : storedTargetOf({ targetKind, targetHostId: hostId, targetDeviceId })
}

/** What filters a list by a machine, or by none. */
export const machineFilter = (machine?: WorkflowMachineRef): MachineFilter => ({
  targetDeviceId: machine?.id,
  targetHostId: machine && (storedTargetColumns(machineTarget(machine)).targetHostId || undefined)
})

/** The machine of a run. A container that another one replaced under its name is not it. */
export const machineOfRun = (byKey: ReadonlyMap<string, WorkflowMachine>, run: RunTarget) => {
  const ref = runMachine(run)
  const machine = ref ? byKey.get(workflowMachineKey(ref)) : undefined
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
    /** The name of a run's machine, or its id once the account cannot see it. Empty for a run without one. */
    nameOf: (run: RunTarget) => {
      const ref = runMachine(run)
      return (ref && byKey.get(workflowMachineKey(ref))?.name) ?? run.targetDeviceId ?? ''
    }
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

/** The type of machine a workflow is for. Null when it runs without one. */
export const workflowMachineType = ({ machineInputs }: TypedWorkflow): WorkflowMachineType | null =>
  machineInputs.at(0)?.type ?? null

/** A device's own pages run workflows for Android only. */
export const isAndroidWorkflow = (workflow: TypedWorkflow) => workflowMachineType(workflow) === 'android'
