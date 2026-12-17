import type { WebSocket } from '@fastify/websocket';
import type { ConsoleIdentity } from './console-authorization.client';
import { closeCodeOf, type ConsoleCloseReason } from './console-close-reasons';
import { reasonOfSignal } from './console-pipe';
import { isWithin, type ConsoleCapabilities } from './console-session-policy';

export interface ConsoleMonitorTimings {
  /** From the upgrade until the pipe is established. */
  setupMs: number;
  /** The interval of the ping and of the check against the web app. */
  recheckMs: number;
  /** Without keyboard, pointer or clipboard input for this long, the console closes. */
  idleMs: number;
  /** The longest a console stays open. */
  lifetimeMs: number;
}

export const consoleSetupMs = 10_000;
export const consoleRecheckMs = 10_000;
/**
 * The web recheck answers null for a refusal and for a timeout or an
 * unreachable web app alike. A null answer is asked once more after this
 * delay; only a second null closes the console, so one slow answer does not.
 */
export const consoleRecheckRetryMs = 1_000;

export type ReauthorizeConsole = (
  signal: AbortSignal,
) => Promise<ConsoleIdentity | null>;

/** What a console was admitted as: the account, its session and what it was granted. */
export interface ConsoleGrant {
  userId: string;
  accountSessionId: string;
  capabilities: ConsoleCapabilities;
}

const retryDelay = (signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, consoleRecheckRetryMs);
    signal.addEventListener('abort', done, { once: true });
  });

const closeAbortedSocket = (socket: WebSocket, signal: AbortSignal) => {
  if (socket.readyState !== 1) return;
  const closeReason = reasonOfSignal(signal);
  socket.close(closeCodeOf(closeReason), closeReason);
};

/**
 * Watches an open console: a setup timeout, an idle timeout reset by input,
 * a lifetime, and every `recheckMs` a ping and a new check of the browser's
 * session against the web app. A refused check (asked twice, see
 * `consoleRecheckRetryMs`), a different user or account
 * session, or a lost capability aborts the controller with `revoked`; the
 * close frame carries the abort reason (a `ConsoleCloseReason`).
 */
export const monitorConsoleSession = (
  socket: WebSocket,
  controller: AbortController,
  grant: ConsoleGrant,
  reauthorize: ReauthorizeConsole,
  timings: ConsoleMonitorTimings,
) => {
  const { signal } = controller;
  const verifyIdentity = async () => {
    let current = await reauthorize(signal);
    if (!current && !signal.aborted) {
      await retryDelay(signal);
      current = await reauthorize(signal);
    }
    if (
      current?.userId !== grant.userId ||
      current.accountSessionId !== grant.accountSessionId ||
      !isWithin(grant.capabilities, current.capabilities)
    ) {
      controller.abort('revoked' satisfies ConsoleCloseReason);
    }
  };

  const setup = setTimeout(
    () => controller.abort('upstream_failed' satisfies ConsoleCloseReason),
    timings.setupMs,
  );
  const lifetime = setTimeout(
    () => controller.abort('expired' satisfies ConsoleCloseReason),
    timings.lifetimeMs,
  );
  const idle = setTimeout(
    () => controller.abort('idle' satisfies ConsoleCloseReason),
    timings.idleMs,
  );
  const disconnected = () =>
    controller.abort('closed' satisfies ConsoleCloseReason);
  const stopSocket = () => closeAbortedSocket(socket, signal);
  let heartbeat = true;
  const pong = () => {
    heartbeat = true;
  };
  let renewing = false;
  const recheck = setInterval(() => {
    if (signal.aborted || socket.readyState !== 1) return;
    if (!heartbeat) return disconnected();
    heartbeat = false;
    socket.ping(undefined, undefined, (error) => {
      if (error) disconnected();
    });
    if (renewing) return;
    renewing = true;
    void verifyIdentity()
      .catch(() => controller.abort('revoked' satisfies ConsoleCloseReason))
      .finally(() => {
        renewing = false;
      });
  }, timings.recheckMs);

  socket.once('close', disconnected);
  socket.once('error', disconnected);
  socket.on('pong', pong);
  signal.addEventListener('abort', stopSocket, { once: true });
  // A socket that closed before the listeners were attached never fires again.
  if (socket.readyState > 1) disconnected();

  return {
    /** The pipe is established: setup is over. */
    startStreaming() {
      clearTimeout(setup);
    },
    onInput() {
      idle.refresh();
    },
    dispose() {
      clearInterval(recheck);
      clearTimeout(setup);
      clearTimeout(idle);
      clearTimeout(lifetime);
      signal.removeEventListener('abort', stopSocket);
      socket.off('pong', pong);
      socket.off('close', disconnected);
      socket.off('error', disconnected);
    },
  };
};
