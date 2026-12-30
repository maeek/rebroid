import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { access, readdir, stat } from 'node:fs/promises';
import { Socket } from 'node:net';
import { availableParallelism } from 'node:os';
import type { Duplex, Readable, Writable } from 'node:stream';
import type { PictureEvents, PictureSource } from '@rebroid/rfb';
import type { ConsoleVideo } from '../contracts/console-video';
import { adapterLogger } from '../log';

const logger = adapterLogger('ScreenEncoder');

const DEFAULT_COMMAND = '/usr/local/bin/rebroid-screen-encoder';
const RENDER_DEVICES = '/dev/dri';
/** What the encoder runs as when this process is root: nobody. */
const UNPRIVILEGED_ID = 65_534;
/** The kinds of its messages. */
const ENCODER_NAME = 0;
const UPDATE = 1;
const HEAD_BYTES = 5;
const MAX_MESSAGE_BYTES = 512 * 1024 * 1024;

type EncoderProcess = ChildProcessByStdio<Writable, Readable, Readable>;

export interface ScreenEncoderOptions {
  video: Exclude<ConsoleVideo, 'off'>;
  /** Tests only: replaces the program of the image. */
  command?: string;
  /** How many may run at once. A viewer after them gets no video. */
  max?: number;
}

const renderDeviceOf = async (
  video: ScreenEncoderOptions['video'],
): Promise<string | null> => {
  if (video === 'software') return null;
  if (video !== 'auto') return video;
  const names = await readdir(RENDER_DEVICES).catch(() => []);
  const first = names.filter((name) => /^renderD\d+$/.test(name)).sort()[0];
  return first === undefined ? null : `${RENDER_DEVICES}/${first}`;
};

/** Splits what the encoder writes into its messages. */
const readMessages = (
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

/**
 * Runs the program that turns the screen of a local VNC server into video (see
 * `screen-encoder/`), one for each viewer. It gets a VNC connection of its own.
 */
export class ScreenEncoder {
  readonly #video: ScreenEncoderOptions['video'];
  readonly #command: string;
  readonly #max: number;
  #running = 0;
  #isInstalled: Promise<boolean> | undefined;
  /** What the last one complained about, so that each viewer does not repeat it. */
  #complaint = '';

  constructor({ video, command, max }: ScreenEncoderOptions) {
    this.#video = video;
    this.#command = command ?? DEFAULT_COMMAND;
    this.#max = max ?? Math.max(4, availableParallelism());
  }

  /**
   * `connect` opens a VNC connection past the security handshake, which has to
   * be a socket of this machine. Rejects when there is no video for this viewer.
   */
  async open(
    connect: () => Promise<Duplex>,
    events: PictureEvents,
  ): Promise<PictureSource> {
    if (this.#running >= this.#max) {
      logger.debug('Too many consoles are encoded, so one more gets no video.');
      throw new Error('too many screen encoders');
    }
    this.#running += 1;
    try {
      const child = await this.#start(connect);
      child.once('close', () => {
        this.#running -= 1;
      });
      return this.#sourceOf(child, events);
    } catch (error) {
      this.#running -= 1;
      throw error;
    }
  }

  async #start(connect: () => Promise<Duplex>): Promise<EncoderProcess> {
    this.#isInstalled ??= access(this.#command).then(
      () => true,
      () => {
        logger.debug(`${this.#command} is missing, so consoles have no video.`);
        return false;
      },
    );
    if (!(await this.#isInstalled)) throw new Error('no screen encoder');
    const device = await renderDeviceOf(this.#video);
    const ids = await this.#idsFor(device);
    const vnc = await connect();
    // The program holds the connection from here on.
    try {
      if (!(vnc instanceof Socket)) throw new Error('not a local socket');
      const child = spawn(this.#command, device === null ? [] : [device], {
        stdio: ['pipe', 'pipe', 'pipe', vnc],
        cwd: '/',
        env: { MESA_SHADER_CACHE_DISABLE: 'true' },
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

  async #idsFor(device: string | null) {
    if (process.getuid?.() !== 0) return {};
    const group = device
      ? await stat(device).then(
          ({ gid }) => gid,
          () => UNPRIVILEGED_ID,
        )
      : UNPRIVILEGED_ID;
    return { uid: UNPRIVILEGED_ID, gid: group };
  }

  #sourceOf(child: EncoderProcess, events: PictureEvents): PictureSource {
    let isStopped = false;
    let complaint = '';
    const tell = (line: string) => {
      if (!isStopped) child.stdin.write(`${line}\n`);
    };
    // The program ended; `close` says so.
    child.stdin.on('error', () => undefined);
    child.on('error', () => undefined);
    child.stderr.on('data', (chunk: Buffer) => {
      complaint = (complaint + chunk.toString()).slice(0, 500);
    });
    readMessages(child.stdout, (kind, body) => {
      if (kind === UPDATE) {
        if (!isStopped) events.update(body);
      } else if (kind === ENCODER_NAME) {
        this.#complain(complaint);
        logger.debug(`A console is encoded with ${body.toString()}.`);
      }
    });
    child.once('close', () => {
      if (isStopped) return;
      isStopped = true;
      this.#complain(complaint);
      events.end();
    });
    return {
      ask: () => tell('ask'),
      refresh: () => tell('refresh'),
      limit: (kbit, crf) => tell(`limit ${kbit} ${crf}`),
      stop: () => {
        isStopped = true;
        child.stdin.destroy();
        child.kill();
      },
    };
  }

  #complain(text: string) {
    const complaint = text.trim();
    if (!complaint || complaint === this.#complaint) return;
    this.#complaint = complaint;
    logger.warn(`The screen encoder: ${complaint}`);
  }
}
