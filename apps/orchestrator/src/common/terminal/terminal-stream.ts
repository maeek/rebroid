import type { WebSocket } from '@fastify/websocket';
import { z } from 'zod';
import type { Duplex } from 'node:stream';

export const terminalFrameLimit = 16 * 1024;
const outputWindow = 128 * 1024;
const inputWindow = 64 * 1024;
const control = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ack'), bytes: z.int().min(1).max(outputWindow) }),
  z.object({
    type: z.literal('resize'),
    cols: z.int().min(2).max(500),
    rows: z.int().min(1).max(300),
  }),
]);

const frameBuffer = (data: Buffer | ArrayBuffer | Buffer[]) => {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
};

/** A shell somewhere, whatever carries it. */
export interface TerminalBackend {
  stream: Duplex;
  resize(cols: number, rows: number): Promise<void>;
}

/**
 * Whose fault it is that a terminal ended: the browser broke the protocol, it
 * took no output for too long, or the shell takes no input or fails.
 */
export type TerminalFault = 'browser' | 'slow-browser' | 'shell';

export class TerminalStreamError extends Error {
  constructor(readonly fault: TerminalFault) {
    super('Terminal stream failed.');
    this.name = 'TerminalStreamError';
  }
}

export interface TerminalStreamOptions {
  /** False when the browser was told already that the terminal is ready. */
  sendsReady?: boolean;
  onBytes?: (direction: 'to_browser' | 'to_guest', bytes: number) => void;
}

/**
 * Relays a terminal over a WebSocket. Output is limited to an unacknowledged
 * window; output left unacknowledged for 15 s, an oversized frame, an
 * overfull input buffer or an invalid control message fail the stream with a
 * `TerminalStreamError`. It listens to the socket at once, so whoever had it
 * before loses no frame by calling this in the same turn.
 */
export const streamTerminal = async (
  socket: WebSocket,
  terminal: TerminalBackend,
  signal: AbortSignal,
  onInput: () => void,
  { sendsReady = true, onBytes }: TerminalStreamOptions = {},
) => {
  const { stream } = terminal;
  let outstanding = 0;
  let credit: (() => void) | undefined;
  let stalled: NodeJS.Timeout | undefined;
  let sendPending: (() => void) | undefined;
  let resize: Promise<void> | undefined;
  let dimensions: { cols: number; rows: number } | undefined;
  const streamScope = new AbortController();
  const ioSignal = AbortSignal.any([signal, streamScope.signal]);
  const failure = (fault: TerminalFault = 'browser') =>
    streamScope.abort(new TerminalStreamError(fault));
  const flushResize = async () => {
    while (dimensions && !ioSignal.aborted) {
      const { cols, rows } = dimensions;
      dimensions = undefined;
      await terminal.resize(cols, rows);
    }
  };

  const onFrame = (data: Buffer | ArrayBuffer | Buffer[], binary: boolean) => {
    if (ioSignal.aborted) return;
    const frame = frameBuffer(data);
    if (frame.length > terminalFrameLimit) return failure();
    if (binary) {
      if (!frame.length) return failure();
      if (stream.writableLength + frame.length > inputWindow)
        return failure('shell');
      stream.write(frame, (error) => {
        if (error) failure('shell');
      });
      onBytes?.('to_guest', frame.length);
      onInput();
      return;
    }
    try {
      const message = control.parse(JSON.parse(frame.toString('utf8')));
      if (message.type === 'ack') {
        if (message.bytes > outstanding) return failure();
        outstanding -= message.bytes;
        if (outstanding === 0) {
          clearTimeout(stalled);
          stalled = undefined;
        } else stalled?.refresh();
        credit?.();
        return;
      }
      dimensions = message;
      resize ??= flushResize()
        .catch(() => failure('shell'))
        .finally(() => {
          resize = undefined;
        });
    } catch {
      failure();
    }
  };

  const abort = () => {
    credit?.();
    sendPending?.();
    stream.destroy();
  };
  ioSignal.addEventListener('abort', abort, { once: true });
  socket.on('message', onFrame);
  try {
    ioSignal.throwIfAborted();
    if (sendsReady) socket.send(JSON.stringify({ type: 'ready' }));
    for await (const chunk of stream.iterator({
      destroyOnReturn: false,
    }) as AsyncIterable<Buffer>) {
      for (
        let offset = 0;
        offset < chunk.length;
        offset += terminalFrameLimit
      ) {
        const frame = chunk.subarray(offset, offset + terminalFrameLimit);
        while (!ioSignal.aborted && outstanding + frame.length > outputWindow) {
          await new Promise<void>((resolve) => {
            credit = resolve;
          });
          credit = undefined;
        }
        ioSignal.throwIfAborted();
        outstanding += frame.length;
        stalled ??= setTimeout(() => failure('slow-browser'), 15_000);
        onBytes?.('to_browser', frame.length);
        await new Promise<void>((resolve, reject) => {
          sendPending = () => reject(ioSignal.reason);
          socket.send(frame, { binary: true }, (error) => {
            sendPending = undefined;
            if (error) reject(error);
            else resolve();
          });
        });
      }
    }
    ioSignal.throwIfAborted();
  } catch (error) {
    // Aborting destroys the stream, whose own error says less.
    throw ioSignal.aborted ? ioSignal.reason : error;
  } finally {
    clearTimeout(stalled);
    ioSignal.removeEventListener('abort', abort);
    socket.off('message', onFrame);
  }
};
