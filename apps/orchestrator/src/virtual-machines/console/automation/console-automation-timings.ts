/** The automation console's waits, in milliseconds. Production uses the defaults; specs shorten them. */
export interface ConsoleAutomationTimings {
  /** The least time between two frames asked of the machine: decoding runs on the main thread. */
  frameIntervalMs: number;
  /** After an input, how long a screenshot waits for a newer frame. */
  inputLandMs: number;
  /** A screenshot waits for this long without a framebuffer update... */
  settleQuietMs: number;
  /** ...and for at most this long. */
  settleTimeoutMs: number;
  /** After a paste chord, how long to wait for the guest to draw the paste... */
  pasteLandMs: number;
  /** ...and then for the screen to stay quiet before the next step or the clipboard restore. */
  pasteSettleMs: number;
  /** Reading the guest clipboard; QEMU never answers when it is empty. */
  clipboardReadMs: number;
  /** Writing the guest clipboard. */
  clipboardWriteMs: number;
  /** The answer to SetDesktopSize, and then the forwarded size. */
  resizeMs: number;
  /** On the last release: letting go of held input, and then putting the previous size back. */
  restoreMs: number;
}

export const defaultAutomationTimings: ConsoleAutomationTimings = {
  frameIntervalMs: 200,
  inputLandMs: 1_000,
  settleQuietMs: 100,
  settleTimeoutMs: 1_000,
  pasteLandMs: 2_000,
  pasteSettleMs: 100,
  clipboardReadMs: 1_000,
  clipboardWriteMs: 5_000,
  resizeMs: 5_000,
  restoreMs: 2_000,
};
