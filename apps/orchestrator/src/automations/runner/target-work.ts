/** Work on the machine of a run, which whoever ends it waits for. */
export class TargetWork {
  private readonly pending = new Set<Promise<unknown>>();

  constructor(private readonly signal: AbortSignal) {}

  readonly admit = async <T>(operation: () => Promise<T>) => {
    const work = Promise.resolve().then(() => {
      this.signal.throwIfAborted();
      return operation();
    });
    this.pending.add(work);
    try {
      return await work;
    } finally {
      this.pending.delete(work);
    }
  };

  async settled() {
    await Promise.allSettled(this.pending);
  }
}
