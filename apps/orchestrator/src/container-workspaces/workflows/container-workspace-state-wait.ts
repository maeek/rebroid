import type { awaitedStates } from '@rebroid/core/automation/target-capabilities';
import type { WorkspaceState } from '@rebroid/core/contracts/container-workspaces';
import { waitUntilReached } from '../../workflow-targets/contracts/state-wait';
import type { WorkspaceChanges } from '../lifecycle/workspace-changes';

type AwaitedState = (typeof awaitedStates)['container-workspace'][number];

/** How long to wait between two looks when no change is told. */
export const lookIntervalMs = 5_000;

const reachedBy: Record<AwaitedState, WorkspaceState> = {
  running: 'running',
  'shut-off': 'stopped',
};

const labels: Record<AwaitedState, string> = {
  running: 'the container to run',
  'shut-off': 'the container to be off',
};

interface WorkspaceStateWait {
  id: string;
  state: AwaitedState;
  timeoutMs: number;
  signal?: AbortSignal;
  changes: Pick<WorkspaceChanges, 'subscribe'>;
  /** Asks the engine. Throws when the run may no longer look at the workspace. */
  read: () => Promise<WorkspaceState>;
}

/** Waits until a workspace is in a state. A silent engine does not end the wait. */
export const waitForWorkspaceState = ({
  id,
  state,
  timeoutMs,
  signal,
  changes,
  read,
}: WorkspaceStateWait): Promise<void> =>
  waitUntilReached({
    label: labels[state],
    timeoutMs,
    lookIntervalMs,
    signal,
    look: async () => (await read()) === reachedBy[state],
    listen: (lookSooner) =>
      changes.subscribe((change) => {
        const changed =
          change.kind === 'removed' ? change.id : change.workspace.id;
        if (changed === id) lookSooner();
      }),
  });
