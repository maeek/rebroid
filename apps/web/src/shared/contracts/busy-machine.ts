import type { BusyMachine as OrchestratorBusyMachine } from '@rebroid/core/contracts/automation-runs'
import type { Route } from 'next'

/**
 * A machine that a queued or active run holds. `run` is null for the run of another account, of which an administrator
 * learns no more than that.
 */
export type BusyMachine = Omit<OrchestratorBusyMachine, 'run'> & {
  run: (Pick<NonNullable<OrchestratorBusyMachine['run']>, 'driver' | 'workflowName'> & { href: Route | null }) | null
}
