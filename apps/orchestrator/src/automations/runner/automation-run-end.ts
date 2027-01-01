/**
 * The end of one run, which its execution goes through and a person can cut
 * short. The runner and the execution share it.
 */
export class AutomationRunEnd {
  /**
   * The run does something after a cancellation: it waits for what web still
   * does and runs the steps that always run. The cancellation is stored after
   * that, so the run keeps its machine until then.
   */
  isAwaited = false;
  private stopping: AbortController | undefined;

  get isCleaningUp() {
    return this.stopping !== undefined;
  }

  /** The signal aborts when somebody stops the run once more. */
  begin() {
    this.stopping = new AbortController();
    return this.stopping.signal;
  }

  /** Ends the clean-up, if it has begun. */
  stop() {
    this.stopping?.abort(new Error('The clean-up was stopped.'));
  }
}
