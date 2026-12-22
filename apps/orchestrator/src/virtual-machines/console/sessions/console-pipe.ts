import type { WebSocket } from '@fastify/websocket';
import {
  ClientMessageParser,
  downstreamHandshake,
  filterClientMessage,
  RfbProtocolError,
  upstreamInitHandshake,
  type FilterPolicy,
} from '@rebroid/rfb';
import type { Duplex } from 'node:stream';
import {
  consoleCloseReasons,
  type ConsoleCloseReason,
} from './console-close-reasons';
import { HeldInput } from './console-held-input';
import { ConsoleQueueLimit } from './console-queue-limit';
import { WebSocketDuplex } from './websocket-duplex';

const mebibyte = 1024 * 1024;

/** The pipe's flow control. Exported for the tests. */
export const consolePipeLimits = {
  /** Handed to the browser connection at once. The rest waits here, so progress shows after each part and a ping does not wait behind all of it. */
  writeBytes: 64 * 1024,
  /** A pause in which the browser takes nothing for this long closes the console as `slow_client`. */
  slowClientMs: 30_000,
  /** The viewer's input waiting to be written to the machine; more closes the console. */
  upstreamBufferBytes: mebibyte,
  /** After the machine's VNC connection ends, the time its stop event has to arrive. */
  upstreamEndGraceMs: 500,
} as const;

/** Which way bytes went, for counting. */
export type ConsoleDirection = 'to_browser' | 'to_guest';

export interface ConsolePipeOptions {
  /** The browser's connection. */
  socket: WebSocket;
  /** The machine's VNC connection, as `openVnc` handed it out: past the security handshake. */
  upstream: Duplex;
  /** Read for every message, so the policy can change while the console is open. */
  policy: () => FilterPolicy;
  /** Calls the listener when the policy may have changed. Returns the way to stop. */
  onPolicyChange: (listener: () => void) => () => void;
  /** Aborts with a `ConsoleCloseReason` to end the pipe. */
  signal: AbortSignal;
  /** The viewer pressed a key, moved the pointer or sent clipboard data. */
  onInput: () => void;
  /** Both handshakes are done and `ServerInit` reached the browser. */
  onEstablished: () => void;
  onBytes: (direction: ConsoleDirection, bytes: number) => void;
  /** The browser connection took bytes that were waiting. */
  onDrained: () => void;
}

const isCloseReason = (value: unknown): value is ConsoleCloseReason =>
  consoleCloseReasons.includes(value as ConsoleCloseReason);

/** The reason a signal was aborted with; anything else is a plain close. */
export const reasonOfSignal = (signal: AbortSignal): ConsoleCloseReason =>
  isCloseReason(signal.reason) ? signal.reason : 'closed';

const isProtocolError = (error: unknown): boolean =>
  error instanceof RfbProtocolError ||
  (error instanceof Error && error.cause instanceof RfbProtocolError);

/** What viewers send that counts as presence; framebuffer requests do not. */
const userInputTypes: ReadonlySet<string> = new Set([
  'keyEvent',
  'pointerEvent',
  'clientCutText',
  'qemuExtendedKeyEvent',
]);

/**
 * The console's byte pipe. Opens in the order of the spec: the rest of the
 * handshake with the machine's VNC server (ClientInit, always shared, and
 * ServerInit; `openVnc` did the security phase), the handshake with the
 * browser (RFB 3.8, no security), the machine's `ServerInit` to the browser,
 * then a splice. The browser's messages go through the parser and the filter;
 * the machine's bytes pass untouched.
 *
 * Resolves with why the pipe ended; it never rejects and never writes a close
 * frame (the caller owns the socket). It destroys the machine's stream.
 */
export const runConsolePipe = (
  options: ConsolePipeOptions,
): Promise<ConsoleCloseReason> =>
  new Promise((resolve) => {
    const { socket, upstream, signal, onBytes } = options;
    const downstream = new WebSocketDuplex(socket);
    let finished = false;
    let paused = false;
    let slowTimer: NodeJS.Timeout | undefined;
    let endTimer: NodeJS.Timeout | undefined;
    let stopPolicy: (() => void) | undefined;

    const finish = (reason: ConsoleCloseReason) => {
      if (finished) return;
      finished = true;
      clearTimeout(slowTimer);
      clearTimeout(endTimer);
      stopPolicy?.();
      signal.removeEventListener('abort', onAbort);
      upstream.destroy();
      downstream.destroy();
      resolve(reason);
    };
    const onAbort = () => finish(reasonOfSignal(signal));
    const upstreamEnded = () => {
      if (finished || endTimer) return;
      // The machine's stop event usually follows its socket closing by moments.
      endTimer = setTimeout(
        () => finish('upstream_failed'),
        consolePipeLimits.upstreamEndGraceMs,
      );
    };
    const downstreamEnded = () => {
      finish(isProtocolError(downstream.errored) ? 'protocol_error' : 'closed');
    };

    signal.addEventListener('abort', onAbort, { once: true });
    // A failing stream is reported through its reads and writes, not left unhandled.
    downstream.on('error', () => undefined);
    upstream.on('error', upstreamEnded);
    upstream.once('close', upstreamEnded);
    upstream.once('end', upstreamEnded);
    if (signal.aborted) {
      onAbort();
      return;
    }

    const splice = () => {
      const parser = new ClientMessageParser();
      const held = new HeldInput();
      const toGuest = (bytes: Buffer) => {
        upstream.write(bytes);
        onBytes('to_guest', bytes.length);
      };
      // The viewer's own releases are dropped from here on, so the machine would keep the keys pressed.
      stopPolicy = options.onPolicyChange(() => {
        if (finished || options.policy().control) return;
        for (const release of held.release()) toGuest(release);
      });
      downstream.on('data', (chunk: Buffer) => {
        if (finished) return;
        try {
          for (const message of parser.push(chunk)) {
            if (userInputTypes.has(message.type)) options.onInput();
            const decision = filterClientMessage(message, options.policy());
            if (decision.action === 'drop') continue;
            held.passed(message);
            toGuest(
              decision.action === 'rewrite' ? decision.bytes : message.raw,
            );
          }
        } catch (error) {
          finish(isProtocolError(error) ? 'protocol_error' : 'closed');
          return;
        }
        if (upstream.writableLength > consolePipeLimits.upstreamBufferBytes) {
          finish('upstream_failed');
        }
      });
      downstream.once('end', downstreamEnded);
      downstream.once('close', downstreamEnded);
      downstream.on('error', downstreamEnded);
      downstream.resume();

      const queueLimit = new ConsoleQueueLimit();
      const waiting: Buffer[] = [];
      /** Bytes handed to the browser connection and not taken yet. */
      let writing = 0;
      /** `writing` and what waits here. */
      let unsent = 0;
      const send = () => {
        while (
          waiting.length > 0 &&
          (writing === 0 ||
            writing + waiting[0].length <= consolePipeLimits.writeBytes)
        ) {
          const chunk = waiting.shift() as Buffer;
          writing += chunk.length;
          socket.send(chunk, { binary: true }, (error) =>
            sent(chunk.length, error),
          );
        }
      };
      const sent = (bytes: number, error?: Error) => {
        if (finished) return;
        if (error) {
          finish('closed');
          return;
        }
        writing -= bytes;
        unsent -= bytes;
        queueLimit.drained(bytes, performance.now());
        options.onDrained();
        if (paused && unsent <= queueLimit.bytes / 2) {
          paused = false;
          clearTimeout(slowTimer);
          upstream.resume();
        } else if (paused) {
          slowTimer?.refresh();
        }
        send();
      };
      upstream.on('data', (chunk: Buffer) => {
        if (finished || socket.readyState !== 1) return;
        onBytes('to_browser', chunk.length);
        if (unsent === 0) queueLimit.started(performance.now());
        unsent += chunk.length;
        waiting.push(chunk);
        send();
        if (!paused && unsent > queueLimit.bytes) {
          paused = true;
          upstream.pause();
          slowTimer = setTimeout(
            () => finish('slow_client'),
            consolePipeLimits.slowClientMs,
          );
        }
      });
      options.onEstablished();
    };

    const establish = async () => {
      let stage: 'machine' | 'browser' = 'machine';
      try {
        const init = await upstreamInitHandshake(upstream, {
          shared: true,
          signal,
        });
        stage = 'browser';
        await downstreamHandshake(downstream, { signal });
        downstream.write(init.serverInitBytes);
      } catch (error) {
        if (signal.aborted) finish(reasonOfSignal(signal));
        else if (stage === 'machine') finish('upstream_failed');
        else finish(isProtocolError(error) ? 'protocol_error' : 'closed');
        return;
      }
      if (!finished) splice();
    };
    void establish();
  });
