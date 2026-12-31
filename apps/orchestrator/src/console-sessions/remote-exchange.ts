import type { WebSocket } from '@fastify/websocket';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import type { RemoteDesktopOptions } from '@rebroid/core/contracts/remote-desktops';
import {
  type ConsoleCloseReason,
  reasonOfSignal,
} from './console-close-reasons';
import { rdCleanPathErrors } from './rdp/rdcleanpath';
import { RdCleanPathExchange } from './rdp/rdcleanpath-exchange';
import { serveRdp, type ServeRdpOptions } from './rdp/serve-rdp';
import { type KnownSignIn, SignInExchange } from './sign-in-exchange';
import { serveSsh, serveSshFiles } from './ssh/serve-ssh';
import type { SshFiles } from './ssh/ssh-files';
import type { ConsolePipeOptions } from './vnc/console-pipe';
import { serveVnc } from './vnc/serve-vnc';

export interface ServeRemoteOptions
  extends
    Omit<ServeRdpOptions, 'exchange' | 'signal' | 'socket'>,
    Pick<ConsolePipeOptions, 'policy'>,
    Partial<Pick<ConsolePipeOptions, 'onPolicyChange'>> {
  /** What the person saved for the screen or the terminal. */
  settings: RemoteDesktopOptions | null;
  /** An SSH session for the files of the computer, without a terminal. */
  filesOnly?: boolean;
  /** The saved sign-in, for what Rebroid signs in to itself. */
  signIn: KnownSignIn;
  /** The files of a computer reached over SSH. */
  onFiles: (files: SshFiles) => void;
  /** The ways to sign in that an SSH server offers. */
  onMethods?: (methods: readonly string[]) => void;
}

/** What the browser and Rebroid say to each other before a screen or a terminal opens. */
export interface RemoteExchange {
  /** Opens the computer and serves it until the session ends. Resolves with why, or rejects with the signal's reason. */
  serve(options: ServeRemoteOptions): Promise<ConsoleCloseReason>;
  /** Lets go of the socket, and tells an RDP client that waits for its answer that there is no session. */
  end(reason: ConsoleCloseReason): void;
}

/** Reads the socket from here on, so call it right at the upgrade: a browser may speak first. */
export const startRemoteExchange = (
  protocol: RemoteDesktopProtocol,
  socket: WebSocket,
  signal: AbortSignal,
): RemoteExchange => {
  if (protocol === 'rdp') {
    const exchange = new RdCleanPathExchange(socket);
    const end = (reason: ConsoleCloseReason) =>
      exchange.refuse(
        reason === 'workflow'
          ? rdCleanPathErrors.workflow
          : rdCleanPathErrors.general,
      );
    // Before the monitor's own listener, which closes the socket.
    signal.addEventListener('abort', () => end(reasonOfSignal(signal)), {
      once: true,
    });
    return {
      serve: ({ open, identity, onEstablished, onInput, onBytes, onDrained }) =>
        serveRdp({
          open,
          identity,
          onEstablished,
          onInput,
          onBytes,
          onDrained,
          exchange,
          signal,
          socket,
        }),
      end,
    };
  }
  const exchange = new SignInExchange(socket, signal);
  return {
    serve: ({
      settings,
      filesOnly,
      signIn,
      onFiles,
      onMethods,
      onDrained,
      policy,
      onPolicyChange,
      ...serving
    }) => {
      exchange.offer(signIn);
      if (onMethods) exchange.onMethods = onMethods;
      const session = { ...serving, exchange, signal, socket };
      if (protocol === 'ssh') {
        const serve = filesOnly ? serveSshFiles : serveSsh;
        return serve({ ...session, command: settings?.command, onFiles });
      }
      return serveVnc({
        ...session,
        onDrained,
        exclusive: settings?.exclusive,
        policy,
        onPolicyChange,
      });
    },
    end: () => exchange.dispose(),
  };
};
