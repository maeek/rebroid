/**
 * Settles as `promise` does, or rejects with the signal's reason as soon as it
 * aborts (an already aborted signal throws at once). The work itself carries
 * on and its outcome is dropped. Without a signal it is `promise`.
 *
 * Unlike the libvirt adapter's `connection/abortable`, a value that arrives after the abort
 * is not handed back: use it for work that has nothing to release.
 */
export const abortable = <T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> => {
  if (!signal) return promise;
  signal.throwIfAborted();
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise
      .finally(() => signal.removeEventListener('abort', onAbort))
      .then(resolve, reject);
  });
};
