import { machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import type { AutomationRun, WorkflowMachine, WorkflowMachineRef } from '@/shared/contracts/automation'
import type { FeatureCheck } from '@/shared/navigation/area'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

type RunTarget = Pick<AutomationRun, 'targetKind' | 'targetDeviceId' | 'targetHostId'>

/** The machine a run is on. */
export const runMachine = ({ targetKind, targetDeviceId, targetHostId }: RunTarget): WorkflowMachineRef =>
  targetKind === 'virtual-machine'
    ? { kind: targetKind, hostId: targetHostId ?? '', id: targetDeviceId }
    : { kind: targetKind, id: targetDeviceId }

/** One text per machine. A UUID is only unique on its host, so a virtual machine's names both. */
export const workflowMachineKey = (machine: WorkflowMachineRef) =>
  machine.kind === 'virtual-machine'
    ? `${machine.kind}:${machine.hostId}:${machine.id}`
    : `${machine.kind}:${machine.id}`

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

/** The kind in the Machines list, and the type of workflow the machine runs. */
export const workflowMachineKinds: Record<
  WorkflowMachine['kind'],
  { listed: MachineKindId; type: WorkflowMachineType }
> = {
  managed: { listed: 'android', type: 'android' },
  external: { listed: 'external', type: 'android' },
  'virtual-machine': { listed: 'virtual-machine', type: 'virtual-machine' }
}

/** The types a workflow can have here: those with a kind of machine that is on. Android when none is. */
export const availableTypes = (enabled: FeatureCheck): WorkflowMachineType[] => {
  const types = Object.values(workflowMachineKinds)
    .filter(({ listed }) => enabled(machineKinds[listed].feature))
    .map(({ type }) => type)
  return types.length ? [...new Set(types)] : ['android']
}

type TypedWorkflow = { machineInputs: readonly { type: WorkflowMachineType }[] }

/** The type of machine a workflow is for. */
export const workflowMachineType = ({ machineInputs }: TypedWorkflow) => machineInputs[0].type

/** Schedules, webhooks, shortcuts and a device's own pages run workflows for Android only. */
export const isAndroidWorkflow = (workflow: TypedWorkflow) => workflowMachineType(workflow) === 'android'
