import type { awaitedStates } from '@rebroid/core/automation/target-capabilities';
import type { WorkspaceState } from '@rebroid/core/contracts/container-workspaces';
import { waitForOperation } from '../../common/wait-for-operation';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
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
export const waitForWorkspaceState = async ({
  id,
  state,
  timeoutMs,
  signal,
  changes,
  read,
}: WorkspaceStateWait): Promise<void> => {
  signal?.throwIfAborted();
  const expiry = new AbortController();
  const timer = setTimeout(
    () =>
      expiry.abort(
        new TargetOperationError(
          `Timed out waiting for ${labels[state]}.`,
          'failed',
          { timedOut: true },
        ),
      ),
    timeoutMs,
  );
  const ends = signal
    ? AbortSignal.any([signal, expiry.signal])
    : expiry.signal;
  let lookSooner = () => {};
  const stopListening = changes.subscribe((change) => {
    const changed = change.kind === 'removed' ? change.id : change.workspace.id;
    if (changed === id) lookSooner();
  });
  try {
    for (;;) {
      ends.throwIfAborted();
      // Set before it looks, so a change in between is not missed.
      const changed = new Promise<void>((resolve) => {
        lookSooner = resolve;
      });
      if ((await waitForOperation(read(), ends)) === reachedBy[state]) return;
      const interval = setTimeout(lookSooner, lookIntervalMs);
      try {
        await waitForOperation(changed, ends);
      } finally {
        clearTimeout(interval);
      }
    }
  } finally {
    clearTimeout(timer);
    stopListening();
  }
};
