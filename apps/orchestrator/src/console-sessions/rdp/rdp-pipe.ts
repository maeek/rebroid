import type { Duplex } from 'node:stream';
import { BrowserBackpressure } from '../browser-backpressure';
import {
  reasonOfSignal,
  type ConsoleCloseReason,
} from '../console-close-reasons';
import { TextFrameError, WebSocketDuplex } from '../websocket-duplex';
import {
  consolePipeLimits,
  type ConsolePipeOptions,
} from '../vnc/console-pipe';

/** A guest that takes nothing for this long ends the session. Shorter than the monitor takes to miss a paused browser. */
export const slowGuestMs = 15_000;

export interface RdpPipeOptions extends Pick<
  ConsolePipeOptions,
  'socket' | 'signal' | 'onInput' | 'onBytes' | 'onDrained'
> {
  /** The TLS session with the guest. */
  guest: Duplex;
  /**
   * The browser went on after its answer, so it accepted the guest. Its bytes
   * wait for this. False ends the session because another certificate is
   * trusted by now, and so does a failure.
   */
  onAccepted: () => Promise<boolean>;
}

/**
 * Copies bytes between the browser and the guest's TLS session until one of
 * them ends. This process holds the TLS session, so the RDP inside it passes
 * here in the clear; only the sign-in is protected on its own, and only when
 * the guest chose CredSSP. Rebroid copies the bytes without reading them, so it
 * filters nothing and takes every message of the browser for input. Each side
 * is paused while the other is slow.
 *
 * Resolves with why it ended; it never rejects and leaves closing the socket
 * to the caller. It destroys the guest's stream.
 */
export const runRdpPipe = (
  options: RdpPipeOptions,
): Promise<ConsoleCloseReason> =>
  new Promise((resolve) => {
    const { socket, guest, signal, onBytes } = options;
    const browser = new WebSocketDuplex(socket);
    let finished = false;
    let slowGuest: NodeJS.Timeout | undefined;
    let endTimer: NodeJS.Timeout | undefined;
    const backpressure = new BrowserBackpressure({
      source: guest,
      slowMs: consolePipeLimits.slowClientMs,
      onSlow: () => finish('slow_client'),
    });

    const finish = (reason: ConsoleCloseReason) => {
      if (finished) return;
      finished = true;
      backpressure.stop();
      clearTimeout(slowGuest);
      clearTimeout(endTimer);
      signal.removeEventListener('abort', onAbort);
      guest.destroy();
      browser.destroy();
      // A paused socket would not notice that the browser closes its end.
      socket.resume();
      resolve(reason);
    };
    const onAbort = () => finish(reasonOfSignal(signal));
    const guestEnded = () => {
      if (finished) return;
      // As for VNC: the machine's stop event says more, and arrives moments later.
      endTimer ??= setTimeout(
        () => finish('upstream_failed'),
        consolePipeLimits.upstreamEndGraceMs,
      );
    };

    // ---- to the guest ----

    let accepted = false;
    /** What the browser sent until it was accepted. */
    let early: Buffer[] | null = null;
    const resumeBrowser = () => {
      if (finished) return;
      clearTimeout(slowGuest);
      slowGuest = undefined;
      options.onDrained();
      socket.resume();
    };
    const toGuest = (chunk: Buffer) => {
      onBytes('to_guest', chunk.length);
      // A few messages can still arrive after the pause.
      if (guest.write(chunk) || slowGuest || !guest.writable) return;
      socket.pause();
      slowGuest = setTimeout(() => finish('upstream_failed'), slowGuestMs);
      guest.once('drain', resumeBrowser);
    };
    const accept = () => {
      socket.pause();
      options.onAccepted().then(
        (isTrusted) => {
          if (finished) return;
          if (!isTrusted) {
            finish('identity_changed');
            return;
          }
          accepted = true;
          for (const chunk of early ?? []) toGuest(chunk);
          early = null;
          if (!slowGuest) socket.resume();
        },
        () => finish('upstream_failed'),
      );
    };
    browser.on('data', (chunk: Buffer) => {
      if (finished) return;
      options.onInput();
      if (accepted) {
        toGuest(chunk);
        return;
      }
      if (early) {
        early.push(chunk);
        return;
      }
      early = [chunk];
      accept();
    });

    // ---- to the browser ----

    guest.on('data', (chunk: Buffer) => {
      if (finished || socket.readyState !== 1) return;
      onBytes('to_browser', chunk.length);
      backpressure.queued(chunk.length);
      socket.send(chunk, { binary: true }, (error) => {
        if (finished) return;
        if (error) {
          finish('closed');
          return;
        }
        backpressure.taken(chunk.length);
        options.onDrained();
      });
    });

    // ---- how it ends ----

    const browserEnded = () =>
      finish(
        browser.errored instanceof TextFrameError ? 'protocol_error' : 'closed',
      );
    browser.on('error', browserEnded);
    browser.once('end', browserEnded);
    browser.once('close', browserEnded);
    guest.on('error', guestEnded);
    guest.once('end', guestEnded);
    guest.once('close', guestEnded);
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    // It can end between the handshake and here.
    else if (guest.destroyed) guestEnded();
  });
