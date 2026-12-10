import type { ContainerLogEntry } from '../../docker.types';

const frameHeaderBytes = 8;

const hasFrameHeader = (buffer: Buffer, offset: number) =>
  buffer.length - offset >= frameHeaderBytes &&
  buffer[offset] <= 3 &&
  buffer[offset + 1] === 0 &&
  buffer[offset + 2] === 0 &&
  buffer[offset + 3] === 0;

type DockerLogStream = ContainerLogEntry['stream'];

const readFrames = (
  buffer: Buffer,
): { stream: DockerLogStream; payload: Buffer }[] => {
  // TTY logs and some Docker-compatible engines return plain text.
  if (!hasFrameHeader(buffer, 0))
    return [{ stream: 'stdout', payload: buffer }];

  const frames: { stream: DockerLogStream; payload: Buffer }[] = [];
  let offset = 0;
  while (offset < buffer.length) {
    if (!hasFrameHeader(buffer, offset)) {
      throw new Error('Invalid container log frame header.');
    }
    const payloadStart = offset + frameHeaderBytes;
    const next = payloadStart + buffer.readUInt32BE(offset + 4);
    if (next > buffer.length) {
      throw new Error('Incomplete container log frame.');
    }
    frames.push({
      stream: buffer[offset] === 2 ? 'stderr' : 'stdout',
      payload: buffer.subarray(payloadStart, next),
    });
    offset = next;
  }
  return frames;
};

export const decodeDockerLogStream = (buffer: Buffer): string =>
  Buffer.concat(readFrames(buffer).map(({ payload }) => payload)).toString(
    'utf8',
  );

const timestampPrefix =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})) ?/;

/**
 * Splits a log read into lines that keep their stream. A line can span frames,
 * so bytes are joined per stream before decoding to keep UTF-8 intact.
 */
export const decodeDockerLogEntries = (
  buffer: Buffer,
  timestamps: boolean,
): ContainerLogEntry[] => {
  const entries: ContainerLogEntry[] = [];
  const pending: Record<DockerLogStream, Buffer[]> = { stdout: [], stderr: [] };
  const push = (stream: DockerLogStream, bytes: Buffer) => {
    const line = bytes.toString('utf8').replace(/\r$/, '');
    const match = timestamps ? timestampPrefix.exec(line) : null;
    entries.push({
      stream,
      timestamp: match?.[1] ?? null,
      text: match ? line.slice(match[0].length) : line,
    });
  };
  for (const { stream, payload } of readFrames(buffer)) {
    let start = 0;
    for (
      let end = payload.indexOf(0x0a, start);
      end !== -1;
      end = payload.indexOf(0x0a, start)
    ) {
      push(
        stream,
        Buffer.concat([...pending[stream], payload.subarray(start, end)]),
      );
      pending[stream] = [];
      start = end + 1;
    }
    if (start < payload.length) pending[stream].push(payload.subarray(start));
  }
  for (const stream of ['stdout', 'stderr'] as const) {
    if (pending[stream].length) push(stream, Buffer.concat(pending[stream]));
  }
  return entries;
};
