/** The host connection was stopped (feature off, host disabled or shutdown). */
export class HostStoppedError extends Error {
  override name = 'HostStoppedError';

  constructor() {
    super('The host connection was stopped.');
  }
}

/**
 * Settles with `promise`, or rejects with the signal's reason as soon as it
 * aborts. A value that arrives after the abort goes to `onLate`, so a
 * connection that opened too late can still be closed.
 */
export const abortable = <T>(
  promise: Promise<T>,
  signal: AbortSignal,
  onLate?: (value: T) => void,
): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      reject(signal.reason);
    };
    if (signal.aborted) {
      onAbort();
    } else {
      signal.addEventListener('abort', onAbort, { once: true });
    }
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        if (settled) {
          onLate?.(value);
          return;
        }
        settled = true;
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        if (settled) return;
        settled = true;
        reject(error);
      },
    );
  });

/**
 * Runs `run` with a signal that aborts with `reason` once `deadlineMs` passed
 * before it settled, and with `signal` at any time.
 */
export const withDeadline = async <T>(
  deadlineMs: number,
  reason: Error,
  signal: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> => {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(reason), deadlineMs);
  try {
    return await run(
      signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal,
    );
  } finally {
    clearTimeout(timer);
  }
};

/** Resolves after `ms`, or rejects with the signal's reason when it aborts first. */
export const abortableSleep = (
  ms: number,
  signal: AbortSignal,
): Promise<void> =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

/** Resolves once the signal aborts. */
export const whenAborted = (signal: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    if (signal.aborted) resolve();
    else signal.addEventListener('abort', () => resolve(), { once: true });
  });
