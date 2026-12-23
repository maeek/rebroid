import {
  availableMachineTypes,
  machineTypeTargets,
  type WorkflowMachineType
} from '@rebroid/core/automation/machine-types'
import { machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import { mayUseTargetKind, type WorkflowAccount } from '@/shared/permissions/workflows'
import type { AutomationRun, WorkflowMachine, WorkflowMachineRef } from '@/shared/contracts/automation'
import type { FeatureCheck } from '@/shared/navigation/area'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

type RunTarget = Pick<AutomationRun, 'targetKind' | 'targetDeviceId' | 'targetHostId' | 'targetContainerId'>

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

/** The machine as schedules and run requests name it. */
export const machineTarget = (machine: WorkflowMachineRef): WorkflowTargetRef => {
  const { kind, id } = machine
  if (kind === 'virtual-machine') return { kind, hostId: machine.hostId, uuid: id }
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

/** Finds the machine of a run among those an account can see. */
export const workflowMachineLookup = (machines: readonly WorkflowMachine[]) => {
  const byKey = new Map(machines.map(machine => [workflowMachineKey(machine), machine]))
  return {
    byKey,
    of: (run: RunTarget) => byKey.get(workflowMachineKey(runMachine(run))),
    /** The name of a run's machine, or its id once the account cannot see it. */
    nameOf: (run: RunTarget) => byKey.get(workflowMachineKey(runMachine(run)))?.name ?? run.targetDeviceId
  }
}

/** A type that this release can run. */
export type AvailableMachineType = Exclude<WorkflowMachineType, 'docker'>

export const isAvailableType = (type: WorkflowMachineType | null | undefined): type is AvailableMachineType =>
  availableMachineTypes.some(available => available === type)

/** The kind in the Machines list, and the type of workflow the machine runs. */
export const workflowMachineKinds: Record<
  WorkflowMachine['kind'],
  { listed: MachineKindId; type: AvailableMachineType }
> = {
  managed: { listed: 'android', type: 'android' },
  external: { listed: 'external', type: 'android' },
  'virtual-machine': { listed: 'virtual-machine', type: 'virtual-machine' }
}

const mayUseType = (account: WorkflowAccount, type: AvailableMachineType) => {
  const kind = machineTypeTargets[type]
  return kind !== null && mayUseTargetKind(account, kind)
}

/** The types an account can give a workflow: with a kind of machine that is on and that it may use. Android when none is. */
export const availableTypes = (account: WorkflowAccount, enabled: FeatureCheck): AvailableMachineType[] => {
  const types = Object.values(workflowMachineKinds)
    .filter(({ listed, type }) => enabled(machineKinds[listed].feature) && mayUseType(account, type))
    .map(({ type }) => type)
  return types.length ? [...new Set(types)] : ['android']
}

/** The type for a new workflow: the requested one, or the only one there is. Undefined when there are several to ask about. */
export const newWorkflowType = (types: readonly AvailableMachineType[], requested: string | null | undefined) =>
  types.length > 1 ? types.find(type => type === requested) : (types[0] ?? 'android')

type TypedWorkflow = { machineInputs: readonly { type: WorkflowMachineType }[] }

/** The type of machine a workflow is for. */
export const workflowMachineType = ({ machineInputs }: TypedWorkflow) => machineInputs[0].type

/** Webhooks, shortcuts and a device's own pages run workflows for Android only. */
export const isAndroidWorkflow = (workflow: TypedWorkflow) => workflowMachineType(workflow) === 'android'
