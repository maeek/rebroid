import type { Socket } from 'node:net';
import { connectSocket } from '../connection/connect-socket';

/** The deadline for connecting to a VNC socket. */
export const CONSOLE_CONNECT_DEADLINE_MS = 5_000;

/** `connectSocket` for the Unix socket at `path`. */
export const connectUnixSocket = (
  path: string,
  deadlineMs: number,
  signal?: AbortSignal,
): Promise<Socket> => connectSocket({ path }, deadlineMs, signal);
