/** The automation console's waits, in milliseconds. Production uses the defaults; specs shorten them. */
export interface ConsoleAutomationTimings {
  /**
   * The least time between two frames asked of the machine: decoding runs on
   * the main thread. Move it to a worker if the event-loop delay passes 20 ms at
   * p99. Measured with four busy consoles: about 15 ms, on a fast machine.
   */
  frameIntervalMs: number;
  /** After an input, how long a screenshot waits for a newer frame, and a clipboard read for newer text. */
  inputLandMs: number;
  /** A screenshot waits for this long without a framebuffer update... */
  settleQuietMs: number;
  /** ...and for at most this long. */
  settleTimeoutMs: number;
  /** Reading the guest clipboard; QEMU never answers when it is empty. */
  clipboardReadMs: number;
  /** How long a write waits for the guest to ask for the text, which many do only when a program pastes. */
  clipboardWriteMs: number;
  /** The answer to SetDesktopSize, and then the forwarded size. */
  resizeMs: number;
  /** How long a pointer event waits for the guest to use its tablet. */
  pointerMs: number;
  /** At the end: letting go of held input, and then putting the previous size back. */
  restoreMs: number;
}

export const defaultAutomationTimings: ConsoleAutomationTimings = {
  frameIntervalMs: 200,
  inputLandMs: 1_000,
  settleQuietMs: 100,
  settleTimeoutMs: 1_000,
  clipboardReadMs: 1_000,
  clipboardWriteMs: 1_000,
  resizeMs: 5_000,
  pointerMs: 3_000,
  restoreMs: 2_000,
};
