import { Transform } from 'node:stream';

const HEADER_BYTES = 8;

/**
 * Splits Docker's multiplexed attach stream (8-byte header: stream type, three
 * zero bytes, big-endian length) into stdout, which it emits with
 * backpressure, and stderr, which it hands to `onStderr`. Payload bytes are
 * passed on as views of the incoming chunks as soon as they arrive, so a
 * frame split across chunks is never joined or copied.
 */
export class DockerStreamDemuxer extends Transform {
  private readonly header = Buffer.alloc(HEADER_BYTES);
  private headerBytes = 0;
  private stream = 0;
  private remaining = 0;

  constructor(private readonly onStderr: (chunk: Buffer) => void) {
    super();
  }

  override _transform(
    chunk: Buffer,
    _encoding: BufferEncoding,
    callback: (error?: Error | null) => void,
  ) {
    let offset = 0;
    while (offset < chunk.length) {
      if (this.remaining === 0) {
        const copied = chunk.copy(
          this.header,
          this.headerBytes,
          offset,
          offset + HEADER_BYTES - this.headerBytes,
        );
        this.headerBytes += copied;
        offset += copied;
        if (this.headerBytes < HEADER_BYTES) break;
        this.headerBytes = 0;
        this.stream = this.header.readUInt8(0);
        this.remaining = this.header.readUInt32BE(4);
        if (this.stream > 2) {
          callback(new Error('Unexpected Docker attach stream frame.'));
          return;
        }
        continue;
      }
      const end = Math.min(chunk.length, offset + this.remaining);
      const payload = chunk.subarray(offset, end);
      this.remaining -= payload.length;
      offset = end;
      if (this.stream === 1) this.push(payload);
      else if (this.stream === 2) this.onStderr(payload);
    }
    callback();
  }

  override _flush(callback: (error?: Error | null) => void) {
    callback(
      this.headerBytes > 0 || this.remaining > 0
        ? new Error('Docker attach stream ended inside a frame.')
        : null,
    );
  }
}
