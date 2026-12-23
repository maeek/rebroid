import {
  StepTimeLimitError,
  type StepExpiredError,
} from '../../workflow-targets/contracts/machine-ports';

/**
 * Waits for work until the time limit of its step passes, and then fails with
 * what `left` says about it. The work itself goes on. Null leaves the failure to
 * the work, and a canceled run waits for it.
 */
export const untilStepExpires = <T>(
  work: Promise<T>,
  signal: AbortSignal | undefined,
  left: (timeoutMs: number) => StepExpiredError | null,
): Promise<T> => {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      const reason: unknown = signal.reason;
      if (!(reason instanceof StepTimeLimitError)) return;
      const expired = left(reason.timeoutMs);
      if (expired) reject(expired);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    void work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener('abort', onAbort));
  });
};
