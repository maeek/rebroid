/** Settles work nobody awaits, so a failure is reported instead of becoming an unhandled rejection. */
export function runInBackground(
  label: string,
  operation: Promise<unknown>,
): void {
  operation.catch((error: unknown) => {
    console.warn(`${label} failed.`, error);
  });
}

/**
 * Settles a media state call such as `play()` or an AudioContext `resume()`, `suspend()` or
 * `close()`. These reject only when autoplay is blocked or the element or context has already
 * moved on; the next gesture or state change tries again, so there is nothing to report.
 */
export function settleMediaCall(call: Promise<unknown> | undefined): void {
  if (!call) return;
  call.catch(() => {
    // Expected, see above.
  });
}
