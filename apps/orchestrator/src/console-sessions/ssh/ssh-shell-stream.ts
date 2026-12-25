import { Duplex } from 'node:stream';
import type { Client, ClientChannel } from 'ssh2';

/** After the shell's output ended, the time its exit code has to arrive. */
const exitGraceMs = 1_000;

/**
 * The channel of a shell as a stream that settles by itself: it ends when the
 * shell does and fails when the connection is lost. ssh2's own channel looks
 * the same in both cases, and closes only once the server answers.
 */
export class SshShellStream extends Duplex {
  /** Null until the shell ended, and for one that a signal ended. */
  exitCode: number | null = null;
  private hasExited = false;
  private isLost = false;
  private isFinished = false;
  private grace: NodeJS.Timeout | undefined;

  constructor(
    client: Client,
    private readonly channel: ClientChannel,
    private readonly connection: Duplex,
  ) {
    super();
    // Whoever reads it sees why it failed, and at its end nobody does.
    this.on('error', () => undefined);
    client.once('close', () => {
      this.isLost = true;
    });
    channel.on('data', (chunk: Buffer) => {
      if (!this.push(chunk)) channel.pause();
    });
    // With a terminal there is none, but unread it would hold up the rest.
    channel.stderr.resume();
    channel.on('exit', (code: number | null) => {
      this.hasExited = true;
      this.exitCode = code;
    });
    channel.on('end', () => {
      this.grace = setTimeout(() => this.finish(), exitGraceMs);
    });
    channel.on('close', () => {
      if (this.isLost && !this.hasExited) {
        this.destroy(new Error('The SSH connection was lost.'));
      } else {
        this.finish();
      }
    });
    // Reported through `close`.
    channel.on('error', () => undefined);
  }

  private finish() {
    clearTimeout(this.grace);
    if (this.isFinished) return;
    this.isFinished = true;
    this.push(null);
  }

  override _read() {
    this.channel.resume();
  }

  override _write(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ) {
    this.channel.write(chunk, () => {
      // The channel only waits for the window that the server grants, which can be endless.
      if (this.connection.writableNeedDrain) {
        this.connection.once('drain', () => callback());
      } else {
        callback();
      }
    });
  }

  override _destroy(
    error: Error | null,
    callback: (error?: Error | null) => void,
  ) {
    clearTimeout(this.grace);
    this.channel.destroy();
    callback(error);
  }
}
