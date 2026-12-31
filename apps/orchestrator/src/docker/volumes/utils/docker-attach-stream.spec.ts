import { describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';
import { DockerStreamDemuxer } from './docker-attach-stream';

const frame = (stream: 0 | 1 | 2 | 3, payload: Buffer) => {
  const header = Buffer.alloc(8);
  header.writeUInt8(stream, 0);
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
};

/** Feeds `bytes` in pieces of `size` and collects stdout and stderr. */
const demux = async (bytes: Buffer, size: number) => {
  const stderr: Buffer[] = [];
  const demuxer = new DockerStreamDemuxer((chunk) => stderr.push(chunk));
  const pieces: Buffer[] = [];
  for (let offset = 0; offset < bytes.length; offset += size)
    pieces.push(bytes.subarray(offset, offset + size));
  Readable.from(pieces).pipe(demuxer);
  const stdout: Buffer[] = [];
  for await (const chunk of demuxer) stdout.push(chunk as Buffer);
  return {
    stdout: Buffer.concat(stdout),
    stderr: Buffer.concat(stderr).toString(),
  };
};

describe('DockerStreamDemuxer', () => {
  const payload = Buffer.from(
    Array.from({ length: 70_000 }, (_, index) => index % 251),
  );
  const stream = Buffer.concat([
    frame(1, payload.subarray(0, 40_000)),
    frame(2, Buffer.from('warning: ')),
    frame(0, Buffer.from('ignored stdin echo')),
    frame(1, Buffer.alloc(0)),
    frame(2, Buffer.from('file changed')),
    frame(1, payload.subarray(40_000)),
  ]);

  it.each([1, 3, 7, 8, 9, 4096, 65_536, stream.length])(
    'splits stdout from stderr however the stream is chunked (%i-byte chunks)',
    async (size) => {
      const { stdout, stderr } = await demux(stream, size);

      expect(stdout.equals(payload)).toBe(true);
      expect(stderr).toBe('warning: file changed');
    },
  );

  it('fails on an unknown stream type', async () => {
    await expect(demux(frame(3, Buffer.from('x')), 64)).rejects.toThrow(
      'Unexpected Docker attach stream frame.',
    );
  });

  it.each([
    ['a header', stream.subarray(0, 4)],
    ['a payload', stream.subarray(0, 100)],
  ])('fails when the stream ends inside %s', async (_, truncated) => {
    await expect(demux(truncated, 64)).rejects.toThrow(
      'Docker attach stream ended inside a frame.',
    );
  });
});
