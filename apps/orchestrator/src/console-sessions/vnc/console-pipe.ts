import type { WebSocket } from '@fastify/websocket';
import {
  ClientMessageParser,
  downstreamHandshake,
  filterClientMessage,
  RfbProtocolError,
  upstreamInitHandshake,
  withContinuousUpdates,
  type FilterPolicy,
} from '@rebroid/rfb';
import type { Duplex } from 'node:stream';
import { BrowserBackpressure } from '../browser-backpressure';
import {
  reasonOfSignal,
  type ConsoleCloseReason,
} from '../console-close-reasons';
import { TextFrameError, WebSocketDuplex } from '../websocket-duplex';
import { HeldInput } from './console-held-input';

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
  /** The machine's VNC connection, past the security handshake. */
  upstream: Duplex;
  /** Asks the server to disconnect its other viewers. */
  exclusive?: boolean;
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

const isViolation = (error: unknown) =>
  error instanceof RfbProtocolError || error instanceof TextFrameError;

const isProtocolError = (error: unknown): boolean =>
  isViolation(error) || (error instanceof Error && isViolation(error.cause));

const reasonOfBrowserError = (error: unknown): ConsoleCloseReason =>
  isProtocolError(error) ? 'protocol_error' : 'closed';

/** What viewers send that counts as presence; framebuffer requests do not. */
const userInputTypes: ReadonlySet<string> = new Set([
  'keyEvent',
  'pointerEvent',
  'clientCutText',
  'qemuExtendedKeyEvent',
]);

/** What the two directions of an open console share. */
interface OpenPipe {
  options: ConsolePipeOptions;
  /** The machine's connection, with continuous updates. */
  upstream: Duplex;
  isFinished: () => boolean;
  finish: (reason: ConsoleCloseReason) => void;
}

/**
 * Passes the viewer's messages that the policy allows to the machine. Returns
 * the way to stop listening for a changed policy.
 */
const copyToMachine = (
  { options, upstream, isFinished, finish }: OpenPipe,
  downstream: Duplex,
): (() => void) => {
  const parser = new ClientMessageParser();
  const held = new HeldInput();
  const toGuest = (bytes: Buffer) => {
    upstream.write(bytes);
    options.onBytes('to_guest', bytes.length);
  };
  const passAllowed = (chunk: Buffer) => {
    for (const message of parser.push(chunk)) {
      if (userInputTypes.has(message.type)) options.onInput();
      const decision = filterClientMessage(message, options.policy());
      if (decision.action === 'drop') continue;
      held.passed(message);
      toGuest(decision.action === 'rewrite' ? decision.bytes : message.raw);
    }
  };
  // The viewer's own releases are dropped from here on, so the machine would keep the keys pressed.
  const stopPolicy = options.onPolicyChange(() => {
    if (isFinished() || options.policy().control) return;
    for (const release of held.release()) toGuest(release);
  });
  downstream.on('data', (chunk: Buffer) => {
    if (isFinished()) return;
    try {
      passAllowed(chunk);
    } catch (error) {
      finish(reasonOfBrowserError(error));
      return;
    }
    if (upstream.writableLength > consolePipeLimits.upstreamBufferBytes) {
      finish('upstream_failed');
    }
  });
  return stopPolicy;
};

/** Passes the machine's bytes to the browser, a part at a time. */
const copyToBrowser = (
  { options, upstream, isFinished, finish }: OpenPipe,
  backpressure: BrowserBackpressure,
) => {
  const { socket } = options;
  const waiting: Buffer[] = [];
  /** Bytes handed to the browser connection and not taken yet. */
  let writing = 0;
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
    if (isFinished()) return;
    if (error) {
      finish('closed');
      return;
    }
    writing -= bytes;
    backpressure.taken(bytes);
    options.onDrained();
    send();
  };
  upstream.on('data', (chunk: Buffer) => {
    if (isFinished() || socket.readyState !== 1) return;
    options.onBytes('to_browser', chunk.length);
    backpressure.queued(chunk.length);
    waiting.push(chunk);
    send();
  });
};

/**
 * The console's byte pipe. Opens in the order of the spec: the rest of the
 * handshake with the machine's VNC server (ClientInit, shared unless `exclusive`, and
 * ServerInit; the caller did the security phase), the handshake with the
 * browser (RFB 3.8, no security), the machine's `ServerInit` to the browser,
 * then a splice. The browser's messages go through the parser and the filter;
 * the machine's bytes pass untouched, with continuous updates between them for a
 * machine that has none.
 *
 * Resolves with why the pipe ended; it never rejects and never writes a close
 * frame (the caller owns the socket). It destroys the machine's stream.
 */
export const runConsolePipe = (
  options: ConsolePipeOptions,
): Promise<ConsoleCloseReason> =>
  new Promise((resolve) => {
    const { socket, signal } = options;
    const upstream = withContinuousUpdates(options.upstream);
    const downstream = new WebSocketDuplex(socket);
    let finished = false;
    let endTimer: NodeJS.Timeout | undefined;
    let stopPolicy: (() => void) | undefined;
    const backpressure = new BrowserBackpressure({
      source: upstream,
      slowMs: consolePipeLimits.slowClientMs,
      onSlow: () => finish('slow_client'),
    });

    const finish = (reason: ConsoleCloseReason) => {
      if (finished) return;
      finished = true;
      backpressure.stop();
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
      finish(reasonOfBrowserError(downstream.errored));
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
      const pipe = { options, upstream, isFinished: () => finished, finish };
      stopPolicy = copyToMachine(pipe, downstream);
      downstream.once('end', downstreamEnded);
      downstream.once('close', downstreamEnded);
      downstream.on('error', downstreamEnded);
      downstream.resume();
      copyToBrowser(pipe, backpressure);
      options.onEstablished();
    };

    const establish = async () => {
      let stage: 'machine' | 'browser' = 'machine';
      try {
        const init = await upstreamInitHandshake(upstream, {
          shared: !options.exclusive,
          signal,
        });
        stage = 'browser';
        await downstreamHandshake(downstream, { signal });
        downstream.write(init.serverInitBytes);
      } catch (error) {
        if (signal.aborted) finish(reasonOfSignal(signal));
        else if (stage === 'machine') finish('upstream_failed');
        else finish(reasonOfBrowserError(error));
        return;
      }
      if (!finished) splice();
    };
    void establish();
  });
