import { describe, it, expect } from 'vitest';
import {
  decodeDockerLogEntries,
  decodeDockerLogStream,
  DockerLogEntryDecoder,
} from './docker-log-stream';

const frame = (type: number, payload: Buffer) => {
  const header = Buffer.alloc(8);
  header[0] = type;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
};

describe('decodeDockerLogStream', () => {
  it('preserves the order and UTF-8 content of stdout and stderr frames', () => {
    const character = Buffer.from('🚀');
    expect(
      decodeDockerLogStream(
        Buffer.concat([
          frame(
            1,
            Buffer.concat([Buffer.from('started '), character.subarray(0, 2)]),
          ),
          frame(1, Buffer.concat([character.subarray(2), Buffer.from('\n')])),
          frame(2, Buffer.from('warning\n')),
        ]),
      ),
    ).toBe('started 🚀\nwarning\n');
  });

  it('keeps plain-text logs readable', () => {
    expect(decodeDockerLogStream(Buffer.from('started\n'))).toBe('started\n');
  });

  it('rejects a truncated frame without printing its binary header', () => {
    expect(() =>
      decodeDockerLogStream(frame(1, Buffer.from('test')).subarray(0, 10)),
    ).toThrow('Incomplete container log frame.');
  });
});

describe('decodeDockerLogEntries', () => {
  it('keeps each line with its stream and timestamp', () => {
    const character = Buffer.from('🚀');
    expect(
      decodeDockerLogEntries(
        Buffer.concat([
          frame(
            1,
            Buffer.concat([
              Buffer.from('2026-12-10T13:00:00.123456789Z started '),
              character.subarray(0, 2),
            ]),
          ),
          frame(2, Buffer.from('2026-12-10T13:00:01Z warning\r\n')),
          frame(1, Buffer.concat([character.subarray(2), Buffer.from('\n')])),
        ]),
        true,
      ),
    ).toEqual([
      {
        stream: 'stderr',
        timestamp: '2026-12-10T13:00:01Z',
        text: 'warning',
      },
      {
        stream: 'stdout',
        timestamp: '2026-12-10T13:00:00.123456789Z',
        text: 'started 🚀',
      },
    ]);
  });

  it('reads plain-text logs as stdout without timestamps', () => {
    expect(decodeDockerLogEntries(Buffer.from('one\ntwo'), false)).toEqual([
      { stream: 'stdout', timestamp: null, text: 'one' },
      { stream: 'stdout', timestamp: null, text: 'two' },
    ]);
  });
});

describe('DockerLogEntryDecoder', () => {
  it('rejects a read that stops inside a frame', () => {
    const decoder = new DockerLogEntryDecoder(false);
    decoder.push(frame(1, Buffer.from('test\n')).subarray(0, 10));
    expect(() => decoder.end()).toThrow('Incomplete container log frame.');
  });
});
