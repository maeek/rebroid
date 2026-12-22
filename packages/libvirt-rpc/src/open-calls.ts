// Which calls the daemon still has to answer, by the signal they were started
// with. The protocol cannot cancel a call, so an aborted one still occupies
// the daemon and its connection.

interface OpenCalls {
  count: number;
  answered: Promise<void>;
  resolve: () => void;
}

const openCalls = new WeakMap<AbortSignal, OpenCalls>();

/** Counts a call as open until the returned function is called, once. */
export function callOpened(signal: AbortSignal | undefined): () => void {
  if (!signal) return () => undefined;
  let open = openCalls.get(signal);
  if (!open) {
    let resolve = (): void => undefined;
    const answered = new Promise<void>((done) => (resolve = done));
    open = { count: 0, answered, resolve };
    openCalls.set(signal, open);
  }
  const calls = open;
  calls.count += 1;
  return () => {
    calls.count -= 1;
    if (calls.count > 0) return;
    openCalls.delete(signal);
    calls.resolve();
  };
}

/**
 * Resolves once every call started with this signal was answered or its
 * connection closed. An aborted call rejects at once but stays open: the
 * daemon still works on it and counts it against its limit per client.
 */
export const callsAnswered = async (signal: AbortSignal): Promise<void> => {
  await openCalls.get(signal)?.answered;
};
