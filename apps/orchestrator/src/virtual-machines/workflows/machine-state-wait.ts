import {
  LibvirtAdapterError,
  type LibvirtMachineInsightsPort,
  type MachineRef,
  type MachineState,
} from '@rebroid/libvirt-adapter/contracts';
import type { awaitedStates } from '@rebroid/core/automation/target-capabilities';
import { waitForOperation } from '../../common/wait-for-operation';
import { TargetOperationError } from '../../workflow-targets/contracts/machine-ports';
import type { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { machineOperationFailure } from './machine-operation-failure';

/** How long to wait between two looks. Asking the guest agent is slow, so it is not asked more often. */
export const lookIntervalMs = 5_000;

const statesOf: Record<'running' | 'shut-off', readonly MachineState[]> = {
  running: ['running', 'blocked'],
  // A crashed machine is off, as it is for snapshots.
  'shut-off': ['shutoff', 'crashed'],
};

type AwaitedState = (typeof awaitedStates)['virtual-machine'][number];

const labels: Record<AwaitedState, string> = {
  running: 'the machine to run',
  'shut-off': 'the machine to be off',
  'guest-agent': 'the guest agent to answer',
};

/** The host may come back before the wait ends, so these do not end it. */
const isHostAway = (error: unknown) =>
  error instanceof LibvirtAdapterError &&
  ['HostUnavailable', 'ConnectionLost', 'Timeout'].includes(error.kind);

const isNotFound = (error: unknown) =>
  error instanceof LibvirtAdapterError && error.kind === 'NotFound';

export const isRunning = (state: MachineState) =>
  statesOf.running.includes(state);

export const isOff = (state: MachineState) =>
  statesOf['shut-off'].includes(state);

interface MachineStateWait {
  model: Pick<InventoryReadModel, 'readFresh' | 'subscribe'>;
  insights: Pick<LibvirtMachineInsightsPort, 'guest'>;
  ref: MachineRef;
  state: AwaitedState;
  timeoutMs: number;
  signal?: AbortSignal;
  /** Throws when the run may no longer look at the machine. */
  assertAllowed: () => void;
  /** Whether the machine leaves its host when it stops, as a transient one does. */
  isGoneWhenOff: () => boolean;
}

/**
 * Waits until a machine is in a state. Only what the host says now counts: an
 * event of the read model makes this look sooner, but its snapshot, which may
 * be stale, decides nothing.
 */
export const waitForMachineState = async ({
  model,
  insights,
  ref,
  state,
  timeoutMs,
  signal,
  assertAllowed,
  isGoneWhenOff,
}: MachineStateWait): Promise<void> => {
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

  let seen: MachineState | undefined;
  const isReached = async (): Promise<boolean> => {
    if (state === 'guest-agent')
      return (await insights.guest(ref, ends)).agent === 'connected';
    ({
      machine: { state: seen },
    } = await model.readFresh(ref, ends));
    return statesOf[state].includes(seen);
  };

  let lookSooner = () => {};
  const stopListening = model.subscribe((event) => {
    if (state === 'guest-agent') return;
    const machines = event.kind === 'machine' ? [event.machine] : [];
    if (event.kind === 'host-machines') machines.push(...event.machines);
    const changed = machines.some(
      (machine) =>
        machine.hostId === ref.hostId &&
        machine.uuid === ref.uuid &&
        machine.state !== seen,
    );
    if (changed) lookSooner();
  });
  try {
    for (;;) {
      ends.throwIfAborted();
      assertAllowed();
      // Set before it looks, so a change in between is not missed.
      const changed = new Promise<void>((resolve) => {
        lookSooner = resolve;
      });
      const reached = await waitForOperation(isReached(), ends).catch(
        (error: unknown) => {
          ends.throwIfAborted();
          if (isHostAway(error)) return false;
          if (state === 'shut-off' && isNotFound(error) && isGoneWhenOff())
            return true;
          throw machineOperationFailure('Waiting', error, false);
        },
      );
      if (reached) return;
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
