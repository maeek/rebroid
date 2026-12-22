const maxLagMs = 1_000;

/**
 * Buffers between the relay and the browser can hold seconds of old picture.
 * The viewer reports the last video frame it received. While it is too far
 * behind, it gets no more frames, and the video queue then resumes at a key
 * frame. A viewer that never reports is not held back.
 */
export class DisplayViewerLag {
  private readonly unseen: { sequence: number; sentAt: number }[] = [];
  private nextSequence = 0;
  private reporting = false;
  private onCaughtUp: (() => void) | undefined;

  /** Records a sent frame. Returns a promise when the viewer has to catch up first. */
  sent(): Promise<void> | undefined {
    const sequence = this.nextSequence++;
    if (!this.reporting) return;
    const sentAt = Date.now();
    this.unseen.push({ sequence, sentAt });
    if (sentAt - this.unseen[0]!.sentAt < maxLagMs) return;
    return new Promise((resolve) => {
      this.onCaughtUp = resolve;
    });
  }

  received(sequence: number): void {
    this.reporting = true;
    while (this.unseen[0] && this.unseen[0].sequence <= sequence)
      this.unseen.shift();
    if (!this.unseen.length) this.onCaughtUp?.();
  }
}
