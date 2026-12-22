import type { WebSocket } from '@fastify/websocket';
import type { ConsoleAuthorization } from './console-authorization.client';
import { closeCodeOf, type ConsoleCloseReason } from './console-close-reasons';
import { reasonOfSignal } from './console-pipe';
import { isWithin, type ConsoleCapabilities } from './console-session-policy';

export interface ConsoleMonitorTimings {
  /** From the upgrade until the pipe is established. */
  setupMs: number;
  /** The interval of the ping and of the check against the web app. */
  recheckMs: number;
  /** How long a console stays open without an answer from the web app. */
  unverifiedMs: number;
  /** Without keyboard, pointer or clipboard input for this long, the console closes. Null is no limit. */
  idleMs: number | null;
  /** The longest a console stays open. Null is no limit. */
  lifetimeMs: number | null;
}

export const consoleSetupMs = 10_000;
export const consoleRecheckMs = 10_000;
/** Long enough for the web app to restart. */
export const consoleUnverifiedMs = 60_000;
/** The checks in a row without a sign of the browser that close the console. */
const missedChecks = 2;

export type ReauthorizeConsole = (
  signal: AbortSignal,
) => Promise<ConsoleAuthorization>;

/** What a console was admitted as: the account, its session and what it was granted. */
export interface ConsoleGrant {
  userId: string;
  accountSessionId: string;
  capabilities: ConsoleCapabilities;
}

const closeAbortedSocket = (socket: WebSocket, signal: AbortSignal) => {
  if (socket.readyState !== 1) return;
  const closeReason = reasonOfSignal(signal);
  socket.close(closeCodeOf(closeReason), closeReason);
};

/**
 * Watches an open console: a setup timeout, an idle timeout reset by input
 * and a lifetime when they are set, and every `recheckMs` a ping and a new
 * check of the browser's session against the web app. A refused check, a
 * different user or account session, or a lost capability aborts the
 * controller with `revoked`; a web app that cannot be reached does so with
 * `unverified`, but only `unverifiedMs` after its last good answer. The close
 * frame carries the abort reason (a `ConsoleCloseReason`).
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
    const answer = await reauthorize(signal);
    if (signal.aborted || answer.state === 'unreachable') return;
    if (
      answer.state === 'refused' ||
      answer.identity.userId !== grant.userId ||
      answer.identity.accountSessionId !== grant.accountSessionId ||
      !isWithin(grant.capabilities, answer.identity.capabilities)
    ) {
      controller.abort('revoked' satisfies ConsoleCloseReason);
      return;
    }
    unverified.refresh();
  };

  const setup = setTimeout(
    () => controller.abort('upstream_failed' satisfies ConsoleCloseReason),
    timings.setupMs,
  );
  const unverified = setTimeout(
    () => controller.abort('unverified' satisfies ConsoleCloseReason),
    timings.unverifiedMs,
  );
  const limit = (ms: number | null, reason: ConsoleCloseReason) =>
    ms === null ? undefined : setTimeout(() => controller.abort(reason), ms);
  const lifetime = limit(timings.lifetimeMs, 'expired');
  const idle = limit(timings.idleMs, 'idle');
  const disconnected = () =>
    controller.abort('closed' satisfies ConsoleCloseReason);
  const stopSocket = () => closeAbortedSocket(socket, signal);
  // A pong can wait behind picture on a slow connection, so anything that moves counts.
  let alive = true;
  let missed = 0;
  const markAlive = () => {
    alive = true;
  };
  let renewing = false;
  const recheck = setInterval(() => {
    if (signal.aborted || socket.readyState !== 1) return;
    missed = alive ? 0 : missed + 1;
    alive = false;
    if (missed >= missedChecks) return disconnected();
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
  socket.on('pong', markAlive);
  socket.on('message', markAlive);
  signal.addEventListener('abort', stopSocket, { once: true });
  // A socket that closed before the listeners were attached never fires again.
  if (socket.readyState > 1) disconnected();

  return {
    /** The pipe is established: setup is over. */
    startStreaming() {
      clearTimeout(setup);
    },
    onInput() {
      idle?.refresh();
    },
    /** The browser took bytes that were waiting for it. */
    onDrained: markAlive,
    dispose() {
      clearInterval(recheck);
      clearTimeout(setup);
      clearTimeout(unverified);
      clearTimeout(idle);
      clearTimeout(lifetime);
      signal.removeEventListener('abort', stopSocket);
      socket.off('pong', markAlive);
      socket.off('message', markAlive);
      socket.off('close', disconnected);
      socket.off('error', disconnected);
    },
  };
};
