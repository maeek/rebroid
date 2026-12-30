import { createHash } from 'node:crypto';
import { pipeline, Transform, type Readable } from 'node:stream';

/**
 * Sends a stream through transforms and returns the last of them. A failure
 * of any stream destroys them all, so the reader of the result sees it, and
 * destroying the result stops the source.
 */
export const chain = (source: Readable, ...through: Transform[]): Readable => {
  const last = through.at(-1);
  if (!last) return source;
  pipeline([source, ...through], () => undefined);
  return last;
};

/** Passes data on unchanged and knows its size and SHA-256 at the end. */
export class MeasuringTransform extends Transform {
  private readonly hash = createHash('sha256');
  sizeBytes = 0;

  override _transform(
    data: Buffer,
    _encoding: BufferEncoding,
    callback: (error: null, data: Buffer) => void,
  ) {
    this.hash.update(data);
    this.sizeBytes += data.length;
    callback(null, data);
  }

  sha256() {
    return this.hash.digest('hex');
  }
}
