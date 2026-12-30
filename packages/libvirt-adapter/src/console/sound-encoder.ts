import type { Duplex } from 'node:stream';
import type { SoundEvents, SoundSource } from '@rebroid/rfb';
import { adapterLogger } from '../log';
import { EncoderProgram, readEncoderMessages } from './encoder-program';

const logger = adapterLogger('SoundEncoder');

const DEFAULT_COMMAND = '/usr/local/bin/rebroid-sound-encoder';
/** The kinds of its messages. */
const READY = 0;
const PACKET = 1;

export interface SoundEncoderOptions {
  /** Tests only: replaces the program of the image. */
  command?: string;
  /** How many may run at once. A viewer after them gets no sound. */
  max?: number;
}

/**
 * Runs the program that takes a machine's sound from a local QEMU and makes it
 * small (see `screen-encoder/`), one for each viewer.
 */
export class SoundEncoder {
  readonly #program: EncoderProgram;

  constructor({ command, max }: SoundEncoderOptions = {}) {
    this.#program = new EncoderProgram(command ?? DEFAULT_COMMAND, max);
  }

  /** `connect` is as for `EncoderProgram`. Rejects when there is no sound for this viewer. */
  async open(
    connect: () => Promise<Duplex>,
    events: SoundEvents,
  ): Promise<SoundSource> {
    const child = await this.#program.start(connect);
    let isStopped = false;
    let complaint = '';
    child.stderr.on('data', (chunk: Buffer) => {
      complaint = (complaint + chunk.toString()).slice(0, 500);
    });
    readEncoderMessages(child.stdout, (kind, body) => {
      if (isStopped) return;
      if (kind === READY) events.begin();
      else if (kind === PACKET) events.packet(body);
    });
    child.once('close', () => {
      if (isStopped) return;
      isStopped = true;
      if (complaint) logger.warn(`The sound encoder: ${complaint.trim()}`);
      events.end();
    });
    return {
      stop: () => {
        isStopped = true;
        child.stdin.destroy();
        child.kill();
      },
    };
  }
}
