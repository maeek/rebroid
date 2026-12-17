/** The automation console's waits, in milliseconds. Production uses the defaults; specs shorten them. */
export interface ConsoleAutomationTimings {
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
  /** Putting the previous size back on the last release. */
  restoreMs: number;
}

export const defaultAutomationTimings: ConsoleAutomationTimings = {
  settleQuietMs: 100,
  settleTimeoutMs: 1_000,
  pasteLandMs: 2_000,
  pasteSettleMs: 100,
  clipboardReadMs: 1_000,
  clipboardWriteMs: 5_000,
  resizeMs: 5_000,
  restoreMs: 2_000,
};
