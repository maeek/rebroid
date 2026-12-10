import { Logger } from "@nestjs/common";

const logger = new Logger("FaultIsolation");

/**
 * Runs one step of a fan-out (a close listener, a consumer close, an abort handler) so that its
 * failure neither skips the remaining steps nor escapes the socket or timer callback that ran it.
 */
export function isolate(label: string, run: () => void): void {
  try {
    run();
  } catch (error) {
    logger.error(`${label} failed: ${describeFault(error)}`);
  }
}

/** Settles a promise nobody awaits, so its failure is logged instead of reaching the process. */
export function settleInBackground(
  label: string,
  promise: PromiseLike<unknown>,
): void {
  Promise.resolve(promise).catch((error: unknown) =>
    logger.error(`${label} failed: ${describeFault(error)}`),
  );
}

/** WebSocket close reasons are limited to 123 UTF-8 bytes; `ws` throws beyond that. */
const MAX_CLOSE_REASON_BYTES = 123;

export function closeReason(reason: string): string {
  if (Buffer.byteLength(reason) <= MAX_CLOSE_REASON_BYTES) return reason;
  let result = "";
  let bytes = 0;
  for (const character of reason) {
    const size = Buffer.byteLength(character);
    if (bytes + size > MAX_CLOSE_REASON_BYTES) break;
    result += character;
    bytes += size;
  }
  return result;
}

function describeFault(error: unknown): string {
  if (error instanceof Error) return error.stack ?? error.message;
  try {
    return String(error);
  } catch {
    return "unprintable error";
  }
}
