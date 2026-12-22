import type { AutomationRun, WorkflowMachine, WorkflowMachineRef } from '@/shared/contracts/automation'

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
