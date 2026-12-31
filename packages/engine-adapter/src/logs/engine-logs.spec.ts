import { describe, it, expect, vi } from 'vitest';
import Dockerode from 'dockerode';
import { PassThrough, Readable } from 'node:stream';
import { decodeDockerLogEntries } from './docker-log-stream';
import {
  EngineLogTooLargeError,
  openEngineLogs,
  readBoundedLogs,
  readNewestLogs,
} from './engine-logs';

const frame = (type: number, text: string) => {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(8);
  header[0] = type;
  header.writeUInt32BE(payload.length, 4);
  return Buffer.concat([header, payload]);
};

/** Splits the bytes so that lines, frame headers and characters span chunks. */
const inChunks = (bytes: Buffer, size = 3) => {
  const chunks: Buffer[] = [];
  for (let offset = 0; offset < bytes.length; offset += size)
    chunks.push(bytes.subarray(offset, offset + size));
  return Readable.from(chunks);
};

function fakeEngine(answer: Error | PassThrough | Buffer) {
  const engine = { docker: new Dockerode(), streamDocker: new Dockerode() };
  const dialOn = (docker: Dockerode) =>
    vi
      .spyOn(docker.modem, 'dial')
      .mockImplementation((_options, callback) =>
        answer instanceof Error
          ? callback?.(answer, null)
          : callback?.(null, answer),
      );
  return {
    engine,
    dial: dialOn(engine.docker),
    streamDial: dialOn(engine.streamDocker),
  };
}

describe('openEngineLogs', () => {
  it('asks for the lines and ends the stream with the signal', async () => {
    const response = new PassThrough();
    const { engine, dial, streamDial } = fakeEngine(response);
    const controller = new AbortController();
    const stream = await openEngineLogs(
      engine,
      '../a?b',
      { tail: 20, since: 5, timestamps: true },
      controller.signal,
    );
    expect(streamDial).not.toHaveBeenCalled();
    expect(dial.mock.calls[0][0]).toMatchObject({
      path: '/containers/..%2Fa%3Fb/logs?',
      isStream: true,
      abortSignal: controller.signal,
    });
    expect(dial.mock.calls[0][0].options).toEqual({
      stdout: true,
      stderr: true,
      timestamps: true,
      tail: 20,
      since: 5,
    });

    const failure = new Promise((resolve) => stream.once('error', resolve));
    controller.abort();
    await expect(failure).resolves.toMatchObject({ name: 'AbortError' });
    expect(response.destroyed).toBe(true);
  });

  it('follows a log without a request timeout', async () => {
    const { engine, dial, streamDial } = fakeEngine(new PassThrough());
    await openEngineLogs(
      engine,
      'container-1',
      { tail: 1, timestamps: false, follow: true },
      new AbortController().signal,
    );
    expect(dial).not.toHaveBeenCalled();
    expect(streamDial.mock.calls[0][0].options).toEqual({
      stdout: true,
      stderr: true,
      timestamps: false,
      tail: 1,
      follow: true,
    });
  });

  it.each<[Error | Buffer, string]>([
    [new Error('no such container'), 'no such container'],
    [Buffer.from('a buffered body'), 'Expected a Docker log stream.'],
  ])('fails without a stream: %s', async (answer, message) => {
    const { engine } = fakeEngine(answer);
    await expect(
      openEngineLogs(
        engine,
        'container-1',
        { tail: 1, timestamps: true },
        new AbortController().signal,
      ),
    ).rejects.toThrow(message);
  });
});

describe('reading a log', () => {
  const lines =
    '2026-12-10T13:00:00Z started 🚀\r\n2026-12-10T13:00:01Z ready\n2026-12-10T13:00:02Z $ ';
  // A container with a terminal gets no frame headers.
  const terminal = Buffer.from(lines);
  const terminalEntries = [
    { stream: 'stdout', timestamp: '2026-12-10T13:00:00Z', text: 'started 🚀' },
    { stream: 'stdout', timestamp: '2026-12-10T13:00:01Z', text: 'ready' },
    { stream: 'stdout', timestamp: '2026-12-10T13:00:02Z', text: '$ ' },
  ];

  it('decodes the plain text of a container with a terminal', async () => {
    const read = await readBoundedLogs(inChunks(terminal), terminal.length);
    expect(read).toEqual(terminal);
    expect(decodeDockerLogEntries(read, true)).toEqual(terminalEntries);
    await expect(readNewestLogs(inChunks(terminal), 1_024)).resolves.toEqual(
      terminalEntries,
    );
  });

  it('keeps the newest framed lines that fit', async () => {
    const log = Buffer.concat([
      frame(1, '2026-12-10T13:00:00Z one\n'),
      frame(2, '2026-12-10T13:00:01Z two\n'),
    ]);
    await expect(readNewestLogs(inChunks(log), 40)).resolves.toEqual([
      { stream: 'stderr', timestamp: '2026-12-10T13:00:01Z', text: 'two' },
    ]);
  });

  it('closes a stream that passes the limit', async () => {
    const stream = Readable.from([Buffer.alloc(16), Buffer.alloc(16)]);
    await expect(readBoundedLogs(stream, 20)).rejects.toBeInstanceOf(
      EngineLogTooLargeError,
    );
    expect(stream.destroyed).toBe(true);
  });
});
