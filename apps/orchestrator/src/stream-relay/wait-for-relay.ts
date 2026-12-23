import { StreamRelayError } from './contracts/stream-relay.port';

interface RelayWait<T> {
  resolve(value: T): void;
  /** Also closes what `start` opened. */
  fail(error: unknown): void;
  /** Fails unless the relay answers within this time from now. */
  answerWithin(timeoutMs: number): void;
}

/**
 * Settles once, with what comes first: an answer, a failure or the end of the
 * signal. `start` returns how to close what it opened.
 */
export const waitForRelay = <T>(
  signal: AbortSignal | undefined,
  start: (wait: RelayWait<T>) => () => void,
): Promise<T> =>
  new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    let waiting = true;
    let timer: NodeJS.Timeout | undefined;
    const settle = (finish: () => void) => {
      if (!waiting) return;
      waiting = false;
      clearTimeout(timer);
      signal?.removeEventListener('abort', leave);
      finish();
    };
    const fail = (error: unknown) =>
      settle(() => {
        reject(error);
        close();
      });
    const leave = () => fail(signal?.reason);
    const close = start({
      resolve: (value) => settle(() => resolve(value)),
      fail,
      answerWithin: (timeoutMs) => {
        if (!waiting) return;
        timer = setTimeout(
          () => fail(new StreamRelayError('unavailable')),
          timeoutMs,
        );
      },
    });
    signal?.addEventListener('abort', leave, { once: true });
  });
