import { waitForOperation } from '../common/wait-for-operation';
import { TargetOperationError } from './contracts/machine-ports';

export interface StateWait {
  /** What is waited for, as the end of a sentence: "the machine to run". */
  label: string;
  timeoutMs: number;
  /** How long to wait between two looks when nothing makes it look sooner. */
  lookIntervalMs: number;
  signal?: AbortSignal;
  /**
   * Whether the state is reached. It throws when the wait is over without it,
   * such as when the run may no longer look, and returns false when the machine
   * cannot be asked for the moment.
   */
  look: (signal: AbortSignal) => Promise<boolean>;
  /** Listens for changes that make it look sooner. Returns how to stop that. */
  listen?: (lookSooner: () => void) => () => void;
}

/** Looks at a machine until it is in a state. Fails with a timeout when `timeoutMs` passes first. */
export const waitUntilReached = async ({
  label,
  timeoutMs,
  lookIntervalMs,
  signal,
  look,
  listen,
}: StateWait): Promise<void> => {
  signal?.throwIfAborted();
  const expiry = new AbortController();
  const timer = setTimeout(
    () =>
      expiry.abort(
        new TargetOperationError(`Timed out waiting for ${label}.`, 'failed', {
          timedOut: true,
        }),
      ),
    timeoutMs,
  );
  const ends = signal
    ? AbortSignal.any([signal, expiry.signal])
    : expiry.signal;
  let lookSooner = () => {};
  const stopListening = listen?.(() => lookSooner());
  try {
    for (;;) {
      ends.throwIfAborted();
      // Set before it looks, so a change in between is not missed.
      const changed = new Promise<void>((resolve) => {
        lookSooner = resolve;
      });
      if (await waitForOperation(look(ends), ends)) return;
      const interval = setTimeout(lookSooner, lookIntervalMs);
      try {
        await waitForOperation(changed, ends);
      } finally {
        clearTimeout(interval);
      }
    }
  } finally {
    clearTimeout(timer);
    stopListening?.();
  }
};
