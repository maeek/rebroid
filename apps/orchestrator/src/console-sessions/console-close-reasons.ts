import type { WebSocket } from '@fastify/websocket';

/**
 * Why a console closed. The list is closed: the reason string a browser
 * receives is always one of these names, never text from the machine, the
 * host or the web app.
 */
const consoleCloseReasons = [
  /** The machine stopped, was undefined, or started a new run. */
  'machine_stopped',
  /** No keyboard, pointer or clipboard input for the idle limit, when one is set. */
  'idle',
  /** The session reached its maximum lifetime, when one is set. */
  'expired',
  /** Rebroid is shutting down, or the viewer left. */
  'closed',
  /** The account, its session or its permission changed, or the machine left its scope. */
  'revoked',
  /** Admission was refused. It never says why, so session ids cannot be probed. */
  'denied',
  /** The web app could not be reached to check the browser's access. */
  'unverified',
  /** The machine's VNC server could not be reached, failed, or Rebroid could not finish setting up. */
  'upstream_failed',
  /** The VNC server asks for an authentication Rebroid does not implement. */
  'console_auth_unsupported',
  /** The browser sent something the console protocol does not allow. */
  'protocol_error',
  /** The browser took nothing of what the machine sent for too long. */
  'slow_client',
  /** A console limit was reached. */
  'limit',
  /** A workflow took over the machine. */
  'workflow',
] as const;

export type ConsoleCloseReason = (typeof consoleCloseReasons)[number];

/** WebSocket close codes: normal, policy violation, internal error, try again later. */
const closeCodes: Readonly<Record<ConsoleCloseReason, number>> = {
  machine_stopped: 1000,
  idle: 1000,
  expired: 1000,
  closed: 1000,
  revoked: 1008,
  denied: 1008,
  unverified: 1013,
  upstream_failed: 1011,
  console_auth_unsupported: 1011,
  protocol_error: 1011,
  slow_client: 1013,
  limit: 1013,
  workflow: 1000,
};

export const closeCodeOf = (reason: ConsoleCloseReason): number =>
  closeCodes[reason];

const isCloseReason = (value: unknown): value is ConsoleCloseReason =>
  consoleCloseReasons.includes(value as ConsoleCloseReason);

/** The reason a signal was aborted with; anything else is a plain close. */
export const reasonOfSignal = (signal: AbortSignal): ConsoleCloseReason =>
  isCloseReason(signal.reason) ? signal.reason : 'closed';

/** Closes a browser's socket with the reason, unless it is closed already. */
export const closeConsoleSocket = (
  socket: WebSocket,
  reason: ConsoleCloseReason,
) => {
  if (socket.readyState === 1) socket.close(closeCodeOf(reason), reason);
};
