import type { WebSocket } from '@fastify/websocket';
import {
  streamTerminal,
  TerminalStreamError,
  type TerminalFault,
} from '../../common/terminal/terminal-stream';
import { abortable } from '../../common/abortable';
import type { ConsoleCloseReason } from '../console-close-reasons';
import type { SshFiles } from './ssh-files';
import {
  openSshFiles,
  openSshShell,
  type SshConnectOptions,
  type SshFilesConnection,
  type SshShell,
  type SshShellOptions,
} from './ssh-shell';

interface SshServing {
  /** Aborts with a `ConsoleCloseReason` to end the session. */
  signal: AbortSignal;
  onInput: () => void;
  onEstablished: () => void;
  /** The files of the computer, until the session ends. Called before the browser hears that it is ready. */
  onFiles?: (files: SshFiles) => void;
}

export interface ServeSshOptions extends SshShellOptions, SshServing {
  socket: WebSocket;
  onBytes: (direction: 'to_browser' | 'to_guest', bytes: number) => void;
}

const reasonOfFault: Readonly<Record<TerminalFault, ConsoleCloseReason>> = {
  browser: 'protocol_error',
  'slow-browser': 'slow_client',
  shell: 'upstream_failed',
};

/**
 * Signs in to an SSH server for a browser and serves a shell until the session
 * ends. It has deadlines of its own, so a monitor's setup limit must be over.
 * When the shell ends by itself the browser gets its exit code. Resolves with
 * why the session ended, never rejects, and leaves closing the socket to the
 * caller.
 */
export const serveSsh = async ({
  socket,
  signal,
  exchange,
  onInput,
  onEstablished,
  onFiles,
  onBytes,
  ...options
}: ServeSshOptions): Promise<ConsoleCloseReason> => {
  let shell: SshShell | undefined;
  try {
    shell = await openSshShell({ ...options, exchange });
    // The window may have changed while the shell opened.
    const { terminalSize } = exchange;
    if (terminalSize) void shell.resize(terminalSize.cols, terminalSize.rows);
    shell.files.onUse = onInput;
    onFiles?.(shell.files);
    exchange.ready(true);
    onEstablished();
    // Still in the same turn, so that no message of the browser is lost.
    await streamTerminal(socket, shell, signal, onInput, {
      sendsReady: false,
      onBytes,
    });
    const code = await shell.close();
    if (socket.readyState === 1) {
      socket.send(JSON.stringify({ type: 'exit', code }), () => undefined);
    }
    return 'closed';
  } catch (error) {
    if (error instanceof TerminalStreamError && !signal.aborted) {
      return reasonOfFault[error.fault];
    }
    return exchange.reasonOf(error);
  } finally {
    exchange.dispose();
    await shell?.close();
  }
};

/**
 * Signs in to an SSH server for a browser as `serveSsh` does, and opens no
 * terminal: the socket carries the sign-in, and then only says by being open
 * that the files can be reached.
 */
export const serveSshFiles = async ({
  signal,
  exchange,
  onInput,
  onEstablished,
  onFiles,
  open,
  identity,
}: SshConnectOptions & SshServing): Promise<ConsoleCloseReason> => {
  let connection: SshFilesConnection | undefined;
  try {
    connection = await openSshFiles({ open, exchange, identity });
    const { files, ended } = connection;
    files.onUse = onInput;
    onFiles?.(files);
    exchange.ready(true);
    onEstablished();
    await abortable(ended, signal);
    throw new Error('The SSH connection was lost.');
  } catch (error) {
    return exchange.reasonOf(error);
  } finally {
    exchange.dispose();
    await connection?.close();
  }
};
