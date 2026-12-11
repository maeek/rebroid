/**
 * Holds the release of a device that target preparation connected for one run.
 *
 * The release must run before the run reaches a terminal state: while the run is still active
 * it reserves the device, so a later run cannot bind to the attachment being released.
 */
export class AutomationTargetRelease {
  private pending: (() => Promise<void>) | undefined;

  constructor(private readonly onReleaseError: (error: unknown) => void) {}

  hold(release: (() => Promise<void>) | undefined) {
    this.pending = release;
  }

  /** Releases the held device at most once. A failed release is reported, never thrown. */
  async release() {
    const pending = this.pending;
    this.pending = undefined;
    await pending?.().catch(this.onReleaseError);
  }

  /** Releases the held device, then finishes the run while the release can no longer race it. */
  async releaseThenFinish(finish: () => Promise<void>) {
    await this.release();
    await finish();
  }
}
