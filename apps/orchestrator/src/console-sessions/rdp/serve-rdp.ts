import type { Duplex } from 'node:stream';
import type { ConsoleCloseReason } from '../console-close-reasons';
import type { ServerIdentity } from '../server-identity';
import { rdCleanPathErrors } from './rdcleanpath';
import type { RdCleanPathExchange } from './rdcleanpath-exchange';
import {
  failureOf,
  performRdpHandshake,
  RdpHandshakeError,
} from './rdp-handshake';
import { runRdpPipe, type RdpPipeOptions } from './rdp-pipe';

export interface ServeRdpOptions extends Omit<
  RdpPipeOptions,
  'guest' | 'onAccepted'
> {
  /** Made with the upgraded socket, because the browser speaks first. */
  exchange: RdCleanPathExchange;
  /** Opens the connection, or fails with a `ConsoleFailure` when it knows why. */
  open: (signal: AbortSignal) => Promise<Duplex>;
  identity: ServerIdentity;
  onEstablished: () => void;
}

/**
 * Opens an RDP server for a browser and copies bytes until the session ends.
 * It has a deadline of its own, so a monitor's setup limit must be over.
 * Resolves with why it ended and leaves closing the socket to the caller.
 * Rejects only with the signal's reason.
 */
export const serveRdp = async ({
  exchange,
  open,
  identity,
  onEstablished,
  ...pipe
}: ServeRdpOptions): Promise<ConsoleCloseReason> => {
  let guest: Duplex | undefined;
  try {
    const opened = await performRdpHandshake({
      request: exchange.request,
      openGuest: open,
      checkCertificate: async (fingerprint) => {
        if (await identity.accepts(fingerprint)) return;
        throw new RdpHandshakeError(
          rdCleanPathErrors.certificateChanged,
          'identity_changed',
        );
      },
      signal: pipe.signal,
    });
    guest = opened.guest;
    pipe.signal.throwIfAborted();
    exchange.accept(opened.answer);
    onEstablished();
    return await runRdpPipe({
      ...pipe,
      guest,
      onAccepted: () => identity.pin(opened.fingerprint),
    });
  } catch (error) {
    guest?.destroy();
    pipe.signal.throwIfAborted();
    const { code, x224, closeReason } = failureOf(error);
    exchange.refuse(code, x224);
    return closeReason;
  }
};
