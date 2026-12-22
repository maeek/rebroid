import { machineKinds, type MachineKindId } from '@/shared/model/machines/machine-kinds'
import type { AutomationRun, WorkflowMachine, WorkflowMachineRef } from '@/shared/contracts/automation'
import type { FeatureCheck } from '@/shared/navigation/area'
import type { WorkflowTargetKind } from '@rebroid/core/automation/target-capabilities'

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

/** The kind in the Machines list, and what a workflow's steps are checked against. */
export const workflowMachineKinds: Record<
  WorkflowMachine['kind'],
  { listed: MachineKindId; target: WorkflowTargetKind }
> = {
  managed: { listed: 'android', target: 'device' },
  external: { listed: 'external', target: 'device' },
  'virtual-machine': { listed: 'virtual-machine', target: 'virtual-machine' }
}

/** The kinds of target that are on, by the feature of any machine of that kind. Devices when none is. */
export const enabledTargetKinds = (enabled: FeatureCheck): WorkflowTargetKind[] => {
  const kinds = Object.values(workflowMachineKinds)
    .filter(({ listed }) => enabled(machineKinds[listed].feature))
    .map(({ target }) => target)
  return kinds.length ? [...new Set(kinds)] : ['device']
}

/** Schedules, webhooks, shortcuts and a device's own pages run workflows on devices only. */
export const runsOnDevices = ({ runsOn }: { runsOn: readonly WorkflowTargetKind[] }) => runsOn.includes('device')
