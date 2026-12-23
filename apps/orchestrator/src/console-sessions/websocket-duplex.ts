import type { WebSocket } from '@fastify/websocket';
import { Duplex } from 'node:stream';

type RawData = Buffer | ArrayBuffer | Buffer[];

const toBuffer = (data: RawData): Buffer => {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
};

/** The browser sent a text frame where only bytes are allowed. */
export class TextFrameError extends Error {
  constructor() {
    super('The viewer sent a text frame.');
    this.name = 'TextFrameError';
  }
}

/**
 * A byte stream over a WebSocket's binary frames, so a console protocol can
 * run on a browser connection. Frame borders carry no meaning. A text frame
 * destroys the stream with a `TextFrameError`. Writes go out as
 * binary frames. Reading takes everything at once; the caller bounds what it
 * keeps (a frame is at most the server's maximum payload).
 */
export class WebSocketDuplex extends Duplex {
  private readonly onMessage = (data: RawData, isBinary: boolean) => {
    if (!isBinary) {
      this.destroy(new TextFrameError());
      return;
    }
    this.push(toBuffer(data));
  };
  private readonly onClose = () => {
    this.push(null);
  };
  private readonly onError = (error: Error) => {
    this.destroy(error);
  };

  constructor(private readonly socket: WebSocket) {
    super({ allowHalfOpen: false });
    socket.on('message', this.onMessage);
    socket.once('close', this.onClose);
    socket.once('error', this.onError);
  }

  override _read() {
    // Frames are pushed as they arrive.
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ) {
    if (this.socket.readyState !== 1) {
      callback(new Error('The viewer connection is closed.'));
      return;
    }
    this.socket.send(chunk, { binary: true }, (error) => callback(error));
  }

  override _destroy(
    error: Error | null,
    callback: (error?: Error | null) => void,
  ) {
    this.socket.off('message', this.onMessage);
    this.socket.off('close', this.onClose);
    this.socket.off('error', this.onError);
    callback(error);
  }
}
