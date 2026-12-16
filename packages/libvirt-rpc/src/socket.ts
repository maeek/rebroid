import type { Socket } from "node:net";
import { ConnectionClosedError } from "./errors";

/** Milliseconds a connection attempt may take unless `timeout` says otherwise. */
const DEFAULT_CONNECT_TIMEOUT = 20_000;

/** The `timeout` and `signal` options shared by every way to connect. */
export interface AttemptOptions {
  timeout?: number;
  signal?: AbortSignal;
}

/**
 * Validates a host and port before connecting and returns the port, which
 * defaults to `defaultPort`. `label` names the transport in the message.
 */
export function checkAddress(
  label: string,
  host: string,
  port: number | undefined,
  defaultPort: number,
): number {
  if (host === "" || /[\s\p{Cc}]/u.test(host)) {
    throw new RangeError(`invalid ${label} host ${JSON.stringify(host)}`);
  }
  const value = port ?? defaultPort;
  if (!Number.isInteger(value) || value < 1 || value > 65_535) {
    throw new RangeError(`invalid ${label} port ${value}`);
  }
  return value;
}

/**
 * Runs `work` as one connection attempt that ends after `options.timeout`
 * milliseconds (20 s by default, `Infinity` for no limit) or when
 * `options.signal` aborts. `work` receives the attempt's signal and must stop
 * and release what it opened when it aborts. An abort rejects with the
 * signal's reason; a timeout with a `ConnectionClosedError` whose cause is a
 * `TimeoutError`.
 */
export async function withAttempt<T>(
  description: string,
  options: AttemptOptions,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const { timeout = DEFAULT_CONNECT_TIMEOUT, signal } = options;
  if (Number.isNaN(timeout) || timeout <= 0) {
    throw new RangeError(`invalid connection timeout ${timeout}`);
  }
  signal?.throwIfAborted();
  const attempt = new AbortController();
  const timedOut = new DOMException(
    `${description} timed out after ${timeout} ms`,
    "TimeoutError",
  );
  const timer = Number.isFinite(timeout)
    ? setTimeout(() => attempt.abort(timedOut), timeout)
    : null;
  const onAbort = () => attempt.abort(signal?.reason);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    return await work(attempt.signal);
  } catch (error) {
    if (signal?.aborted) throw signal.reason;
    if (attempt.signal.aborted) {
      throw new ConnectionClosedError("socket-closed", timedOut.message, {
        cause: timedOut,
      });
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * Waits for a socket to connect (`connect`, or `secureConnect` for TLS) and
 * then for the optional `ready` step. Destroys the socket when either fails
 * or `signal` aborts, so a failed connection attempt leaves nothing open.
 */
export async function waitForConnect<S extends Socket>(
  socket: S,
  event: "connect" | "secureConnect",
  signal: AbortSignal,
  ready?: (socket: S) => Promise<void>,
): Promise<void> {
  const aborted = new Promise<never>((_resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    await Promise.race([
      aborted,
      (async () => {
        await new Promise<void>((resolve, reject) => {
          socket.once(event, () => {
            socket.off("error", reject);
            resolve();
          });
          socket.once("error", reject);
        });
        await ready?.(socket);
      })(),
    ]);
  } catch (error) {
    socket.destroy();
    throw error;
  }
}
