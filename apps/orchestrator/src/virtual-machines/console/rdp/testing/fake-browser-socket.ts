import { EventEmitter } from 'node:events';
import type { WebSocket } from '@fastify/websocket';

/** The browser's connection as the RDP code sees it: what is sent is kept, and pausing holds back messages. */
export class FakeBrowserSocket extends EventEmitter {
  readyState = 1;
  readonly sent: Buffer[] = [];
  /** Keeps the callbacks of sends until `flush`, like a browser that is not reading. */
  holdsSends = false;
  isPaused = false;
  private readonly callbacks: ((error?: Error) => void)[] = [];
  private readonly waiting: [Buffer, boolean][] = [];

  /** This object as the code under test takes it. */
  get webSocket(): WebSocket {
    return this as unknown as WebSocket;
  }

  send(data: Buffer, _options: unknown, callback?: (error?: Error) => void) {
    this.sent.push(Buffer.from(data));
    if (!callback) return;
    if (this.holdsSends) this.callbacks.push(callback);
    else queueMicrotask(() => callback());
  }

  /** Reports every pending send as written, or as failed. */
  flush(error?: Error) {
    for (const callback of this.callbacks.splice(0)) callback(error);
  }

  receive(bytes: Uint8Array | string, isBinary = true) {
    const message = Buffer.from(bytes as Uint8Array);
    if (this.isPaused) this.waiting.push([message, isBinary]);
    else this.emit('message', message, isBinary);
  }

  pause() {
    this.isPaused = true;
  }

  resume() {
    this.isPaused = false;
    while (!this.isPaused) {
      const message = this.waiting.shift();
      if (!message) return;
      this.emit('message', ...message);
    }
  }

  close() {
    this.readyState = 3;
    this.emit('close');
  }

  get sentBytes() {
    return Buffer.concat(this.sent);
  }
}
