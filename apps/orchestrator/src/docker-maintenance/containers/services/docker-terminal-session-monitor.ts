import type { WebSocket } from '@fastify/websocket';
import type { ConsoleCloseReason } from '../../../console-sessions/console-close-reasons';
import {
  consoleUnverifiedMs,
  monitorConsoleSession,
  type ReauthorizeConsole,
} from '../../../console-sessions/console-session-monitor';
import type { DockerTerminalIdentity } from './docker-terminal-authorization.service';

const timings = {
  setupMs: 8_000,
  // Shorter than that of other consoles: a shell in a container can do more.
  recheckMs: 5_000,
  unverifiedMs: consoleUnverifiedMs,
  idleMs: 5 * 60_000,
  lifetimeMs: 30 * 60_000,
} as const;

/** What the monitor aborts with, as the audit log names it. */
const consoleReasons = {
  closed: 'disconnected',
  expired: 'session_timeout',
  idle: 'idle_timeout',
  protocol_error: 'protocol_error',
  revoked: 'revoked',
  unverified: 'unverified',
  upstream_failed: 'setup_timeout',
} as const satisfies Partial<Record<ConsoleCloseReason, string>>;

/** Why the session was aborted, if it was. Without a reason of its own, the device changed. */
export const terminalAbortReason = (signal: AbortSignal) => {
  if (!signal.aborted) return undefined;
  const reason: unknown = signal.reason;
  if (reason === 'shutdown') return reason;
  return typeof reason === 'string' && Object.hasOwn(consoleReasons, reason)
    ? consoleReasons[reason as keyof typeof consoleReasons]
    : 'runtime_changed';
};

const closeAbortedSocket = (socket: WebSocket, signal: AbortSignal) => {
  if (socket.readyState !== 1) return;
  switch (terminalAbortReason(signal)) {
    case 'revoked':
      return socket.close(1008, 'Terminal access was revoked.');
    case 'unverified':
      return socket.close(1013, 'Terminal access could not be checked.');
    case 'idle_timeout':
    case 'session_timeout':
      return socket.close(1000, 'Terminal session timed out.');
    case 'setup_timeout':
      return socket.close(1011, 'Terminal setup timed out.');
    default:
      return socket.close(1000, 'Terminal session closed.');
  }
};

/**
 * Watches a terminal as any console is watched, with the terminal's own times
 * and texts. The browser may send nothing before the shell is there.
 */
export const monitorDockerTerminalSession = (
  socket: WebSocket,
  controller: AbortController,
  identity: DockerTerminalIdentity,
  reauthorize: ReauthorizeConsole,
) => {
  const { signal } = controller;
  const abort = (reason: ConsoleCloseReason) => controller.abort(reason);
  const monitor = monitorConsoleSession(
    socket,
    controller,
    identity,
    reauthorize,
    timings,
    (closing) => closeAbortedSocket(closing, signal),
  );
  const earlyMessage = () => abort('protocol_error');
  socket.on('message', earlyMessage);

  return {
    /** Before a shell opens. Unlike an open terminal, it does not open without an answer. */
    async assertStillAllowed() {
      const answer = await reauthorize(signal);
      signal.throwIfAborted();
      if (answer.state === 'unreachable') abort('unverified');
      else if (
        answer.state === 'refused' ||
        answer.identity.userId !== identity.userId ||
        answer.identity.accountSessionId !== identity.accountSessionId
      )
        abort('revoked');
      signal.throwIfAborted();
    },
    startStreaming() {
      monitor.startStreaming();
      socket.off('message', earlyMessage);
    },
    onInput: monitor.onInput,
    dispose() {
      monitor.dispose();
      socket.off('message', earlyMessage);
    },
  };
};
