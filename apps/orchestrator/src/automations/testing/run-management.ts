import { RunManagement } from '../management/run-management';
import type { AutomationExecutionState } from '../runner/automation-runner-execution.types';

/** The state of a run whose steps are not about management. */
export const unusedManagement = () =>
  new RunManagement({
    runId: 'run',
    origin: { trigger: 'manual' },
    workflow: { id: 'workflow', name: 'Nightly' },
    held: {
      remember: () => {},
      giveUp: () => {},
      holdAgain: async () => {},
    },
  });

/** The state of a run whose steps start no other runs. */
export const noChildRuns: Pick<
  AutomationExecutionState,
  'asParent' | 'startChild'
> = {
  asParent: {} as never,
  startChild: () => Promise.reject(new Error('This run starts no others.')),
};
