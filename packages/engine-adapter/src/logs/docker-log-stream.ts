import type { ContainerLogEntry } from '../contracts/platform';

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
 * Splits a log read into lines as its bytes arrive, each line keeping its stream. A line can span
 * frames, so bytes are joined per stream before decoding to keep UTF-8 intact.
 */
export class DockerLogEntryDecoder {
  private rest: Buffer = Buffer.alloc(0);
  /** Unknown until the first frame header could be read. */
  private framed: boolean | undefined;
  private readonly pending: Record<DockerLogStream, Buffer[]> = {
    stdout: [],
    stderr: [],
  };

  constructor(private readonly timestamps: boolean) {}

  /** The lines the chunk completes, in the order they end. */
  push(chunk: Buffer): ContainerLogEntry[] {
    const entries: ContainerLogEntry[] = [];
    let buffer = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk;
    if (this.framed === undefined) {
      if (buffer.length < frameHeaderBytes) {
        this.rest = buffer;
        return entries;
      }
      // TTY logs and some Docker-compatible engines return plain text.
      this.framed = hasFrameHeader(buffer, 0);
    }
    if (!this.framed) {
      this.rest = Buffer.alloc(0);
      this.split('stdout', buffer, entries);
      return entries;
    }
    let offset = 0;
    while (buffer.length - offset >= frameHeaderBytes) {
      if (!hasFrameHeader(buffer, offset)) {
        throw new Error('Invalid container log frame header.');
      }
      const payloadStart = offset + frameHeaderBytes;
      const next = payloadStart + buffer.readUInt32BE(offset + 4);
      if (next > buffer.length) break;
      this.split(
        buffer[offset] === 2 ? 'stderr' : 'stdout',
        buffer.subarray(payloadStart, next),
        entries,
      );
      offset = next;
    }
    buffer = buffer.subarray(offset);
    // Copy a partial frame so the chunk it came from can be released.
    this.rest = buffer.length ? Buffer.from(buffer) : Buffer.alloc(0);
    return entries;
  }

  /** The lines left without a final newline. Throws when the read stopped inside a frame. */
  end(): ContainerLogEntry[] {
    const entries: ContainerLogEntry[] = [];
    if (this.framed === undefined && this.rest.length) {
      this.framed = false;
      this.split('stdout', this.rest, entries);
    } else if (this.rest.length) {
      throw new Error('Incomplete container log frame.');
    }
    this.rest = Buffer.alloc(0);
    for (const stream of ['stdout', 'stderr'] as const) {
      if (this.pending[stream].length) {
        entries.push(this.entry(stream, Buffer.concat(this.pending[stream])));
        this.pending[stream] = [];
      }
    }
    return entries;
  }

  private split(
    stream: DockerLogStream,
    payload: Buffer,
    entries: ContainerLogEntry[],
  ) {
    let start = 0;
    for (
      let end = payload.indexOf(0x0a, start);
      end !== -1;
      end = payload.indexOf(0x0a, start)
    ) {
      const pending = this.pending[stream];
      const bytes = pending.length
        ? Buffer.concat([...pending, payload.subarray(start, end)])
        : payload.subarray(start, end);
      entries.push(this.entry(stream, bytes));
      this.pending[stream] = [];
      start = end + 1;
    }
    if (start < payload.length)
      this.pending[stream].push(Buffer.from(payload.subarray(start)));
  }

  private entry(stream: DockerLogStream, bytes: Buffer): ContainerLogEntry {
    const line = bytes.toString('utf8').replace(/\r$/, '');
    const match = this.timestamps ? timestampPrefix.exec(line) : null;
    return {
      stream,
      timestamp: match?.[1] ?? null,
      text: match ? line.slice(match[0].length) : line,
    };
  }
}

/** Splits a whole log read into lines that keep their stream. */
export const decodeDockerLogEntries = (
  buffer: Buffer,
  timestamps: boolean,
): ContainerLogEntry[] => {
  const decoder = new DockerLogEntryDecoder(timestamps);
  return [...decoder.push(buffer), ...decoder.end()];
};

/** Roughly what a line holds in memory and on the wire. */
const entrySize = (entry: ContainerLogEntry) =>
  entry.text.length + (entry.timestamp?.length ?? 0) + 16;

/** Keeps the newest lines that fit a size budget, dropping the oldest first; always keeps the newest line. */
export class NewestLogEntries {
  private items: ContainerLogEntry[] = [];
  private head = 0;
  private size = 0;

  constructor(private readonly maxBytes: number) {}

  add(entries: readonly ContainerLogEntry[]) {
    for (const entry of entries) {
      this.items.push(entry);
      this.size += entrySize(entry);
      while (this.size > this.maxBytes && this.head < this.items.length - 1) {
        this.size -= entrySize(this.items[this.head]);
        this.head += 1;
      }
    }
    // Release dropped lines once they are most of what is held.
    if (this.head > 1_024 && this.head * 2 > this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
  }

  entries(): ContainerLogEntry[] {
    return this.head ? this.items.slice(this.head) : this.items;
  }
}
