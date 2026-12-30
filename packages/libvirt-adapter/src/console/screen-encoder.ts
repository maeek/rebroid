import { readdir, stat } from 'node:fs/promises';
import type { Duplex } from 'node:stream';
import type { PictureEvents, PictureSource } from '@rebroid/rfb';
import type { ConsoleVideo } from '../contracts/console-video';
import { adapterLogger } from '../log';
import {
  EncoderProgram,
  readEncoderMessages,
  type EncoderProcess,
} from './encoder-program';

const logger = adapterLogger('ScreenEncoder');

const DEFAULT_COMMAND = '/usr/local/bin/rebroid-screen-encoder';
const RENDER_DEVICES = '/dev/dri';
/** The kinds of its messages. */
const ENCODER_NAME = 0;
const UPDATE = 1;

export interface ScreenEncoderOptions {
  video: Exclude<ConsoleVideo, 'off'>;
  /** Tests only: replaces the program of the image. */
  command?: string;
  /** How many may run at once. A viewer after them gets no video. */
  max?: number;
}

/** The group that may use a GPU. One that is missing is left to the program, which says so. */
const groupOf = (device: string) =>
  stat(device).then(
    ({ gid }) => gid,
    () => undefined,
  );

const renderDeviceOf = async (
  video: ScreenEncoderOptions['video'],
): Promise<string | null> => {
  if (video === 'software') return null;
  if (video !== 'auto') return video;
  const names = await readdir(RENDER_DEVICES).catch(() => []);
  const first = names.filter((name) => /^renderD\d+$/.test(name)).sort()[0];
  return first === undefined ? null : `${RENDER_DEVICES}/${first}`;
};

/**
 * Runs the program that turns the screen of a local VNC server into video (see
 * `screen-encoder/`), one for each viewer. It gets a VNC connection of its own.
 */
export class ScreenEncoder {
  readonly #video: ScreenEncoderOptions['video'];
  readonly #program: EncoderProgram;
  /** What the last one complained about, so that each viewer does not repeat it. */
  #complaint = '';

  constructor({ video, command, max }: ScreenEncoderOptions) {
    this.#video = video;
    this.#program = new EncoderProgram(command ?? DEFAULT_COMMAND, max);
  }

  /**
   * `connect` opens a VNC connection past the security handshake, which has to
   * be a socket of this machine. Rejects when there is no video for this viewer.
   */
  async open(
    connect: () => Promise<Duplex>,
    events: PictureEvents,
  ): Promise<PictureSource> {
    return this.#sourceOf(await this.#start(connect), events);
  }

  async #start(connect: () => Promise<Duplex>): Promise<EncoderProcess> {
    const device = await renderDeviceOf(this.#video);
    return this.#program.start(connect, {
      args: device === null ? [] : [device],
      env: { MESA_SHADER_CACHE_DISABLE: 'true' },
      group: device === null ? undefined : await groupOf(device),
    });
  }

  #sourceOf(child: EncoderProcess, events: PictureEvents): PictureSource {
    let isStopped = false;
    let complaint = '';
    const tell = (line: string) => {
      if (!isStopped) child.stdin.write(`${line}\n`);
    };
    child.stderr.on('data', (chunk: Buffer) => {
      complaint = (complaint + chunk.toString()).slice(0, 500);
    });
    readEncoderMessages(child.stdout, (kind, body) => {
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
