import type { WebSocket } from '@fastify/websocket';
import {
  encodeError,
  maxRequestBytes,
  RdCleanPathSyntaxError,
  requestLength,
  type RdCleanPathErrorCode,
} from './rdcleanpath';

/**
 * The one question and answer in front of a browser's RDP session. The browser
 * speaks first and at once, so reading starts with the upgraded socket, before
 * anything else is checked. Its request may be split over several messages.
 */
export class RdCleanPathExchange {
  /** The request, or a rejection with a `RdCleanPathSyntaxError`. Never settles when the browser leaves. */
  readonly request: Promise<Buffer>;
  private received = Buffer.alloc(0);
  private isComplete = false;
  private isAnswered = false;
  private problem: RdCleanPathSyntaxError | null = null;
  private resolve!: (request: Buffer) => void;
  private reject!: (error: RdCleanPathSyntaxError) => void;

  constructor(private readonly socket: WebSocket) {
    this.request = new Promise((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    // Nobody may be waiting for it yet, or any more.
    this.request.catch(() => undefined);
    socket.on('message', this.onMessage);
  }

  /**
   * Answers that the session is open. What the browser sends from here on is
   * the caller's to read, at once. Throws when it did not wait for the answer:
   * what it sent early is lost.
   */
  accept(answer: Buffer) {
    if (this.problem) throw this.problem;
    this.send(answer);
  }

  /** Answers why there is no session, unless the browser has its answer. */
  refuse(code: RdCleanPathErrorCode, x224?: Buffer) {
    if (!this.isAnswered) this.send(encodeError(code, x224));
  }

  private send(answer: Buffer) {
    this.isAnswered = true;
    this.socket.off('message', this.onMessage);
    if (this.socket.readyState === 1) {
      this.socket.send(answer, { binary: true }, () => undefined);
    }
  }

  private readonly onMessage = (data: Buffer, isBinary: boolean) => {
    if (this.problem) return;
    if (this.isComplete) {
      this.fail(new RdCleanPathSyntaxError('bytes after it'));
      return;
    }
    if (!isBinary) {
      this.fail(new RdCleanPathSyntaxError('text'));
      return;
    }
    // A message can be much longer than a request.
    this.received = Buffer.concat([
      this.received,
      data.subarray(0, maxRequestBytes + 1),
    ]);
    try {
      const length = requestLength(this.received);
      if (length === null || this.received.length < length) return;
      if (this.received.length > length) {
        throw new RdCleanPathSyntaxError('bytes after it');
      }
      this.isComplete = true;
      this.resolve(this.received);
    } catch (error) {
      this.fail(error as RdCleanPathSyntaxError);
    }
  };

  private fail(problem: RdCleanPathSyntaxError) {
    this.problem = problem;
    this.reject(problem);
  }
}
