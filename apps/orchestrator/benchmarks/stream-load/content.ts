import { createHash } from 'node:crypto';
import {
  encodeFramebufferUpdateRequest,
  encodePointerEvent,
} from '@rebroid/rfb';

/** The kinds of stream the orchestrator copies, by the pipe that does it. */
export const streamKinds = ['workspace', 'vnc', 'rdp', 'agent'] as const;
export type StreamKind = (typeof streamKinds)[number];

/** `slow` takes `slowShare` of the bitrate, `stopped` takes nothing after the first picture. */
export type ReaderPace = 'fast' | 'slow' | 'stopped';
export const slowShare = 1 / 4;

const patternBytes = 1024 * 1024;
const pattern = createHash('shake256', { outputLength: patternBytes })
  .update('rebroid')
  .digest();
const twice = Buffer.concat([pattern, pattern]);

/** Every source starts elsewhere in the pattern, so streams that are mixed up do not match. */
export const startOf = (source: number) => (source * 4099) % patternBytes;

/** At most `patternBytes` of a stream's picture. */
export const pictureAt = (position: number, length: number) =>
  twice.subarray(
    position % patternBytes,
    (position % patternBytes) + Math.min(length, patternBytes),
  );

/** Compares what arrives with a content that repeats. */
export class RepeatCheck {
  isIntact = true;

  constructor(
    private readonly content: Buffer,
    private position = 0,
  ) {}

  push(chunk: Buffer) {
    for (let read = 0; read < chunk.length && this.isIntact;) {
      const start = this.position % this.content.length;
      const length = Math.min(chunk.length - read, this.content.length - start);
      this.isIntact =
        chunk.compare(
          this.content,
          start,
          start + length,
          read,
          read + length,
        ) === 0;
      this.position += length;
      read += length;
    }
  }
}

/** A stream is the number of its source in 4 bytes, and then its picture. */
export class PictureCheck {
  source: number | null = null;
  private head = Buffer.alloc(0);
  private picture: RepeatCheck | null = null;

  push(chunk: Buffer) {
    if (this.picture) return this.picture.push(chunk);
    this.head = Buffer.concat([this.head, chunk]);
    if (this.head.length < 4) return;
    this.source = this.head.readUInt32BE(0);
    this.picture = new RepeatCheck(pattern, startOf(this.source));
    this.picture.push(this.head.subarray(4));
  }

  get isIntact() {
    return this.picture?.isIntact ?? false;
  }
}

const vncInput = Buffer.concat([
  encodePointerEvent(0, 640, 360),
  encodeFramebufferUpdateRequest(true, {
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
  }),
]);

/** What a reader sends again and again. The VNC pipe parses it, the others do not look at it. */
export const inputOf: Readonly<Record<StreamKind, Buffer>> = {
  workspace: Buffer.from('m,640,360,0,0'),
  vnc: vncInput,
  agent: vncInput,
  rdp: Buffer.from('an encrypted pointer event'),
};
