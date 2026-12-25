import type { WebSocket } from '@fastify/websocket';
import type { RemoteDesktopProtocol } from '@rebroid/core/contracts/remote-desktop-values';
import type { ConsoleCloseReason } from '../../console-sessions/console-close-reasons';
import { rdCleanPathErrors } from '../../console-sessions/rdp/rdcleanpath';
import { RdCleanPathExchange } from '../../console-sessions/rdp/rdcleanpath-exchange';
import {
  serveRdp,
  type ServeRdpOptions,
} from '../../console-sessions/rdp/serve-rdp';
import { SignInExchange } from '../../console-sessions/sign-in-exchange';
import { serveSsh } from '../../console-sessions/ssh/serve-ssh';
import { serveVnc } from '../../console-sessions/vnc/serve-vnc';

type ServeOptions = Omit<ServeRdpOptions, 'exchange' | 'signal' | 'socket'>;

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
      serve: (options) => serveRdp({ ...options, exchange, signal, socket }),
      end,
    };
  }
  const exchange = new SignInExchange(socket, signal);
  return {
    serve: ({ identity, onDrained, ...options }) =>
      protocol === 'ssh'
        ? serveSsh({ ...options, identity, exchange, signal, socket })
        : serveVnc({ ...options, onDrained, exchange, signal, socket }),
    end: () => exchange.dispose(),
  };
};
