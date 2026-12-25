import { encodeSetEncodings } from '@rebroid/rfb';
import type { WebSocket } from 'ws';

/** What a viewer saw when its connection closed. */
export interface ViewerClose {
  code: number;
  reason: string;
}

/**
 * A browser's end of a console WebSocket, for specs: collects the bytes the
 * console sends, reads exact lengths from them and plays the viewer's side of
 * the RFB handshake the way noVNC does.
 */
export class ConsoleViewer {
  readonly closed: Promise<ViewerClose>;
  private received = Buffer.alloc(0);
  /** The messages before a sign-in's session opens, not read yet. */
  private texts: { type: string }[] = [];
  private ended = false;
  private readonly waiters = new Set<() => void>();

  /** Set to false for a viewer that stops answering pings. */
  answerPings = true;

  constructor(readonly socket: WebSocket) {
    // The WebSocket `injectWS` returns does not answer pings by itself, as a browser does.
    socket.on('ping', (data: Buffer) => {
      if (this.answerPings) socket.pong(data);
    });
    socket.on('message', (data: Buffer, isBinary: boolean) => {
      if (!isBinary) {
        this.texts.push(JSON.parse(data.toString()) as { type: string });
        this.wake();
        return;
      }
      this.received = Buffer.concat([this.received, data]);
      this.wake();
    });
    this.closed = new Promise((resolve) => {
      socket.on('close', (code: number, reason: Buffer) => {
        this.ended = true;
        this.wake();
        resolve({ code, reason: reason.toString() });
      });
    });
  }

  /** The next `length` bytes the console sent. Rejects when the connection closes first. */
  async read(length: number): Promise<Buffer> {
    while (this.received.length < length) {
      if (this.ended) throw new Error('The console closed.');
      await new Promise<void>((resolve) => this.waiters.add(resolve));
    }
    const bytes = this.received.subarray(0, length);
    this.received = this.received.subarray(length);
    return bytes;
  }

  /** The next message of this type that was sent as JSON. Rejects when the connection closes first. */
  async told(type: string): Promise<object> {
    for (;;) {
      const index = this.texts.findIndex((message) => message.type === type);
      if (index !== -1) return this.texts.splice(0, index + 1)[index];
      if (this.ended) throw new Error('The console closed.');
      await new Promise<void>((resolve) => this.waiters.add(resolve));
    }
  }

  /** Sends a message as JSON, as before a sign-in's session opens. */
  say(message: object) {
    this.socket.send(JSON.stringify(message));
  }

  /** Bytes received and not read yet. */
  get pending(): number {
    return this.received.length;
  }

  send(bytes: Uint8Array) {
    this.socket.send(bytes, { binary: true });
  }

  /**
   * The browser side of the handshake, then returns the machine's
   * `ServerInit`. `shared` is the flag in `ClientInit`; the console ignores it.
   */
  async handshake(shared = true): Promise<Buffer> {
    expectBytes(await this.read(12), 'RFB 003.008\n');
    this.send(Buffer.from('RFB 003.008\n'));
    expectBytes(await this.read(2), '\u0001\u0001');
    this.send(Buffer.from([1]));
    expectBytes(await this.read(4), '\u0000\u0000\u0000\u0000');
    this.send(Buffer.from([shared ? 1 : 0]));
    const header = await this.read(24);
    const name = await this.read(header.readUInt32BE(20));
    return Buffer.concat([header, name]);
  }

  /** Sends a SetEncodings with these encodings, as a viewer does after the handshake. */
  sendEncodings(encodings: readonly number[]) {
    this.send(encodeSetEncodings(encodings));
  }

  close() {
    this.socket.close();
  }

  private wake() {
    for (const resolve of [...this.waiters]) resolve();
    this.waiters.clear();
  }
}

const expectBytes = (actual: Buffer, expected: string) => {
  if (!actual.equals(Buffer.from(expected, 'latin1'))) {
    throw new Error(`Unexpected handshake bytes ${actual.toString('hex')}.`);
  }
};
