import type { WebSocket } from '@fastify/websocket';
import { EventEmitter } from 'node:events';

interface FakeMessage {
  data: string;
  isBinary: boolean;
}

type Sent = (error?: Error) => void;

/** Either end of a stream, without a network. Pausing it holds back what it receives. */
export class FakeSocket extends EventEmitter {
  readyState = 1;
  readonly sent: FakeMessage[] = [];
  closedWith: { code: number; reason: string } | null = null;
  isPaused = false;
  /** Keeps the callbacks of sends until `flush`, like an end that is not reading. */
  holdsSends = false;
  /** Whether it answers pings, as a browser does by itself. */
  answersPings = true;
  private readonly callbacks: Sent[] = [];
  private readonly waiting: [Buffer, boolean][] = [];

  /** This object as the code under test takes it. */
  get webSocket(): WebSocket {
    return this as unknown as WebSocket;
  }

  send(data: Buffer, { binary }: { binary: boolean }, sent: Sent) {
    this.sent.push({ data: data.toString(), isBinary: binary });
    if (this.holdsSends) this.callbacks.push(sent);
    else queueMicrotask(() => sent());
  }

  /** Reports every pending send as written, or as failed. */
  flush(error?: Error) {
    for (const sent of this.callbacks.splice(0)) sent(error);
  }

  receive(data: string | Buffer, isBinary = true) {
    this.waiting.push([Buffer.from(data as string), isBinary]);
    this.deliver();
  }

  ping() {
    if (this.answersPings) queueMicrotask(() => this.emit('pong'));
  }

  pause() {
    this.isPaused = true;
  }

  resume() {
    this.isPaused = false;
    this.deliver();
  }

  close(code: number, reason: string) {
    this.closedWith ??= { code, reason };
    this.terminate();
  }

  terminate() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close');
  }

  private deliver() {
    while (!this.isPaused) {
      const message = this.waiting.shift();
      if (!message) return;
      this.emit('message', ...message);
    }
  }
}
