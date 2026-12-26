import type { WebSocket } from '@fastify/websocket';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import type { ConsoleCloseReason } from '../../console-sessions/console-close-reasons';
import { rdCleanPathErrors } from '../../console-sessions/rdp/rdcleanpath';
import { RdCleanPathExchange } from '../../console-sessions/rdp/rdcleanpath-exchange';
import {
  serveRdp,
  type ServeRdpOptions,
} from '../../console-sessions/rdp/serve-rdp';
import type { RemoteDesktopOptions } from '@rebroid/core/contracts/remote-desktops';
import {
  type KnownSignIn,
  SignInExchange,
} from '../../console-sessions/sign-in-exchange';
import type { SshFiles } from '../../console-sessions/ssh/ssh-files';
import { serveSsh } from '../../console-sessions/ssh/serve-ssh';
import { consolePolicyOf } from '../../console-sessions/vnc/console-session-policy';
import { serveVnc } from '../../console-sessions/vnc/serve-vnc';

type ServeOptions = Omit<ServeRdpOptions, 'exchange' | 'signal' | 'socket'> & {
  settings: RemoteDesktopOptions;
  /** The saved sign-in, for what Rebroid signs in to itself. */
  signIn: KnownSignIn;
  /** The files of a computer reached over SSH. */
  onFiles: (files: SshFiles) => void;
};

/** What the browser and Rebroid say to each other before a screen or a terminal opens. */
export interface RemoteDesktopExchange {
  /** Opens the computer and serves it until the session ends. Resolves with why, or rejects with the signal's reason. */
  serve(options: ServeOptions): Promise<ConsoleCloseReason>;
  /** Lets go of the socket, and tells an RDP client that waits for its answer that there is no session. */
  end(): void;
}

/** Reads the socket from here on, so call it right at the upgrade: a browser may speak first. */
export const startExchange = (
  protocol: RemoteDesktopProtocol,
  socket: WebSocket,
  signal: AbortSignal,
): RemoteDesktopExchange => {
  if (protocol === 'rdp') {
    const exchange = new RdCleanPathExchange(socket);
    const end = () => exchange.refuse(rdCleanPathErrors.general);
    // Before the monitor's own listener, which closes the socket.
    signal.addEventListener('abort', end, { once: true });
    return {
      serve: ({
        settings: _settings,
        signIn: _signIn,
        onFiles: _onFiles,
        ...options
      }) => serveRdp({ ...options, exchange, signal, socket }),
      end,
    };
  }
  const exchange = new SignInExchange(socket, signal);
  return {
    serve: ({ identity, onDrained, settings, signIn, onFiles, ...options }) => {
      exchange.offer(signIn);
      return protocol === 'ssh'
        ? serveSsh({
            ...options,
            identity,
            exchange,
            signal,
            socket,
            command: settings.command,
            onFiles,
          })
        : serveVnc({
            ...options,
            onDrained,
            exchange,
            signal,
            socket,
            exclusive: settings.exclusive,
            policy: () =>
              consolePolicyOf({
                control: !settings.viewOnly,
                clipboard: !settings.viewOnly,
              }),
          });
    },
    end: () => exchange.dispose(),
  };
};
