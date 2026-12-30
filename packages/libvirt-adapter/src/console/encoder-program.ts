import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { access } from 'node:fs/promises';
import { Socket } from 'node:net';
import { availableParallelism } from 'node:os';
import type { Duplex, Readable, Writable } from 'node:stream';
import { adapterLogger } from '../log';

const logger = adapterLogger('EncoderProgram');

/** What a program runs as when this process is root: nobody. */
const UNPRIVILEGED_ID = 65_534;
const HEAD_BYTES = 5;
const MAX_MESSAGE_BYTES = 512 * 1024 * 1024;

export type EncoderProcess = ChildProcessByStdio<Writable, Readable, Readable>;

/** Splits what an encoder writes into its messages. */
export const readEncoderMessages = (
  output: Readable,
  onMessage: (kind: number, body: Buffer) => void,
) => {
  let parts: Buffer[] = [];
  let length = 0;
  let needed = HEAD_BYTES;
  output.on('data', (chunk: Buffer) => {
    parts.push(chunk);
    length += chunk.length;
    if (length < needed) return;
    let bytes = Buffer.concat(parts, length);
    needed = HEAD_BYTES;
    while (bytes.length >= HEAD_BYTES) {
      const end = 4 + bytes.readUInt32BE(0);
      if (end > MAX_MESSAGE_BYTES || end < HEAD_BYTES) {
        output.destroy();
        return;
      }
      if (bytes.length < end) {
        needed = end;
        break;
      }
      onMessage(bytes[4], bytes.subarray(HEAD_BYTES, end));
      bytes = bytes.subarray(end);
    }
    parts = [bytes];
    length = bytes.length;
  });
};

interface StartOptions {
  args?: readonly string[];
  env?: NodeJS.ProcessEnv;
  /** The group it runs as, when this process is root. */
  group?: number;
}

/**
 * One of the programs of `screen-encoder/`, which run beside QEMU, one for each
 * viewer. Each gets a VNC connection of its own.
 */
export class EncoderProgram {
  readonly #command: string;
  readonly #max: number;
  #running = 0;
  #isInstalled: Promise<boolean> | undefined;

  /** `max` is how many may run at once. A viewer after them goes without. */
  constructor(command: string, max?: number) {
    this.#command = command;
    this.#max = max ?? Math.max(4, availableParallelism());
  }

  /**
   * `connect` opens a VNC connection past the security handshake, which has to
   * be a socket of this machine. Rejects when the program cannot run.
   */
  async start(
    connect: () => Promise<Duplex>,
    options: StartOptions = {},
  ): Promise<EncoderProcess> {
    if (this.#running >= this.#max) {
      logger.debug(`Too many of ${this.#command} run for one more viewer.`);
      throw new Error('too many encoders');
    }
    this.#running += 1;
    try {
      const child = await this.#spawn(connect, options);
      child.once('close', () => {
        this.#running -= 1;
      });
      // The program ended; `close` says so.
      child.stdin.on('error', () => undefined);
      child.on('error', () => undefined);
      return child;
    } catch (error) {
      this.#running -= 1;
      throw error;
    }
  }

  async #spawn(
    connect: () => Promise<Duplex>,
    { args = [], env = {}, group }: StartOptions,
  ) {
    this.#isInstalled ??= access(this.#command).then(
      () => true,
      () => {
        logger.debug(`${this.#command} is missing, so consoles go without it.`);
        return false;
      },
    );
    if (!(await this.#isInstalled)) throw new Error('no encoder');
    const ids =
      process.getuid?.() === 0
        ? { uid: UNPRIVILEGED_ID, gid: group ?? UNPRIVILEGED_ID }
        : {};
    const vnc = await connect();
    // The program holds the connection from here on.
    try {
      if (!(vnc instanceof Socket)) throw new Error('not a local socket');
      const child = spawn(this.#command, args, {
        stdio: ['pipe', 'pipe', 'pipe', vnc],
        cwd: '/',
        env,
        ...ids,
      }) as unknown as EncoderProcess;
      await new Promise((resolve, reject) => {
        child.once('spawn', resolve);
        child.once('error', reject);
      });
      return child;
    } finally {
      vnc.destroy();
    }
  }
}
