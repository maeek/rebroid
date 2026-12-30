import { useBusyMachine } from '@/shared/model/workflows/busy-machines'
import { MachineRunMark } from './machine-run-mark'
import type { WorkflowMachineRef } from '@/shared/contracts/automation'

/**
 * The line below a machine's name in a gallery. It gives way to the mark while a run uses the machine, so the tiles
 * keep their height when runs come and go.
 */
export const MachineCaption = ({
  machine,
  detail
}: {
  machine: WorkflowMachineRef | null | undefined
  /** What the machine is, in a few words. */
  detail: string
}) =>
  useBusyMachine(machine) ? (
    <MachineRunMark
      machine={machine}
      className='leading-4'
    />
  ) : (
    <span
      className='truncate text-xs leading-4 text-foreground-muted'
      title={detail}
    >
      {detail}
    </span>
  )
