import { describe, it, expect } from 'vitest';
import {
  decodeDockerLogEntries,
  decodeDockerLogStream,
  DockerLogEntryDecoder,
  NewestLogEntries,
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
  it('reads frames and lines split across chunks', () => {
    const log = Buffer.concat([
      frame(
        1,
        Buffer.from('2026-12-10T13:00:00Z one\n2026-12-10T13:00:01Z tw'),
      ),
      frame(1, Buffer.from('o\n')),
      frame(2, Buffer.from('2026-12-10T13:00:02Z three\n')),
    ]);
    const decoder = new DockerLogEntryDecoder(true);
    const entries = [];
    for (let offset = 0; offset < log.length; offset += 3)
      entries.push(...decoder.push(log.subarray(offset, offset + 3)));
    entries.push(...decoder.end());
    expect(entries.map(({ stream, text }) => `${stream}:${text}`)).toEqual([
      'stdout:one',
      'stdout:two',
      'stderr:three',
    ]);
  });

  it('reads a short plain-text log', () => {
    const decoder = new DockerLogEntryDecoder(false);
    expect([...decoder.push(Buffer.from('hi')), ...decoder.end()]).toEqual([
      { stream: 'stdout', timestamp: null, text: 'hi' },
    ]);
  });

  it('rejects a read that stops inside a frame', () => {
    const decoder = new DockerLogEntryDecoder(false);
    decoder.push(frame(1, Buffer.from('test\n')).subarray(0, 10));
    expect(() => decoder.end()).toThrow('Incomplete container log frame.');
  });
});

describe('NewestLogEntries', () => {
  it('drops the oldest lines past the budget and keeps the newest', () => {
    const kept = new NewestLogEntries(40);
    kept.add(
      ['a', 'b', 'c', 'd'].map((text) => ({
        stream: 'stdout' as const,
        timestamp: null,
        text: text.repeat(4),
      })),
    );
    expect(kept.entries().map(({ text }) => text)).toEqual(['cccc', 'dddd']);
  });

  it('keeps the newest line even when it alone is over the budget', () => {
    const kept = new NewestLogEntries(1);
    kept.add([{ stream: 'stdout', timestamp: null, text: 'long line' }]);
    expect(kept.entries()).toHaveLength(1);
  });
});
