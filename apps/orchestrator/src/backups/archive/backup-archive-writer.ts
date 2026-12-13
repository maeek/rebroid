import { createHash } from 'node:crypto';
import { access, open, rename, rm, type FileHandle } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { crc32, createDeflateRaw } from 'node:zlib';
import {
  isSafeBackupEntryName,
  type BackupEntryCompression,
  type BackupManifestEntry,
} from './manifest';

export type BackupArchiveEntrySource =
  Readable | AsyncIterable<Uint8Array> | Uint8Array;

export interface BackupArchiveEntryOptions {
  compression: BackupEntryCompression;
  signal?: AbortSignal;
  /** Called with the archive's total size as entry data is written. */
  onProgress?: (bytesWritten: number) => void;
}

interface CentralRecord {
  name: Buffer;
  method: number;
  time: number;
  date: number;
  crc: number;
  compressedSize: number;
  size: number;
  headerOffset: number;
}

type WriterState =
  'open' | 'writing' | 'finishing' | 'failed' | 'finished' | 'aborted';

const VERSION_ZIP64 = 45;
const VERSION_MADE_BY_UNIX = (3 << 8) | VERSION_ZIP64;
// Bit 3: sizes and CRC follow the data. Bit 11: UTF-8 names.
const FLAGS = 0x0008 | 0x0800;
const METHOD = { store: 0, deflate: 8 } as const;
const FILE_MODE = 0o100600;
const MAX_32 = 0xffffffff;
const MAX_16 = 0xffff;
/** Entry data is written to the file in batches of about this size. */
const WRITE_BATCH_BYTES = 1024 * 1024;

/**
 * Streams a Zip64 archive to `<path>.partial` and renames it to `path` on
 * finish. Entries are written one at a time from streams, so no entry is held
 * in memory; each entry's SHA-256 and size are computed while it is written.
 * Every record uses Zip64 fields, and sizes follow the data in a descriptor.
 *
 * After a failed entry the archive cannot be finished: call abort(), which
 * also stops an entry being written and removes the partial file.
 */
export class BackupArchiveWriter {
  private state: WriterState = 'open';
  private offset = 0;
  private fileClosed = false;
  private pending: Promise<unknown> = Promise.resolve();
  private readonly records: CentralRecord[] = [];
  private readonly written: BackupManifestEntry[] = [];
  private readonly controller = new AbortController();

  private constructor(
    readonly path: string,
    readonly partialPath: string,
    private readonly file: FileHandle,
  ) {}

  static async create(path: string) {
    const partialPath = `${path}.partial`;
    const file = await open(partialPath, 'wx', 0o600);
    return new BackupArchiveWriter(path, partialPath, file);
  }

  /** Bytes written to the archive file so far. */
  get bytesWritten() {
    return this.offset;
  }

  /** Entries written so far, ready for the manifest. */
  get entries(): readonly BackupManifestEntry[] {
    return this.written;
  }

  async addEntry(
    name: string,
    source: BackupArchiveEntrySource,
    options: BackupArchiveEntryOptions,
  ): Promise<BackupManifestEntry> {
    this.assertOpen();
    if (!isSafeBackupEntryName(name))
      throw new Error(`Invalid backup entry name: ${name}`);
    if (this.written.some((entry) => entry.name === name))
      throw new Error(`The backup archive already has an entry ${name}.`);
    this.state = 'writing';
    const writing = this.writeEntry(name, source, options);
    this.pending = writing.catch(() => undefined);
    try {
      const entry = await writing;
      if (this.state === 'writing') this.state = 'open';
      return entry;
    } catch (error) {
      if (this.state === 'writing') this.state = 'failed';
      throw error;
    }
  }

  async finish(): Promise<{ path: string; sizeBytes: number }> {
    this.assertOpen();
    this.state = 'finishing';
    try {
      const centralDirectoryOffset = this.offset;
      await this.write(Buffer.concat(this.records.map(centralHeader)));
      const centralDirectorySize = this.offset - centralDirectoryOffset;
      await this.write(
        endOfCentralDirectory(
          this.records.length,
          centralDirectorySize,
          centralDirectoryOffset,
          this.offset,
        ),
      );
      await this.file.sync();
      await this.closeFile();
      if (await pathExists(this.path))
        throw new Error(
          `A backup named ${basename(this.path)} already exists.`,
        );
      await rename(this.partialPath, this.path);
      await syncDirectory(dirname(this.path));
      this.state = 'finished';
      return { path: this.path, sizeBytes: this.offset };
    } catch (error) {
      this.state = 'failed';
      throw error;
    }
  }

  /** Stops any entry being written and removes the partial file. A finished archive is kept. */
  async abort() {
    if (this.state === 'finished') return;
    this.state = 'aborted';
    this.controller.abort(new Error('The backup archive was aborted.'));
    await this.pending;
    await this.closeFile().catch(() => undefined);
    await rm(this.partialPath, { force: true });
  }

  private async writeEntry(
    name: string,
    source: BackupArchiveEntrySource,
    options: BackupArchiveEntryOptions,
  ): Promise<BackupManifestEntry> {
    const nameBytes = Buffer.from(name, 'utf8');
    const method = METHOD[options.compression];
    const { time, date } = dosDateTime(new Date());
    const headerOffset = this.offset;
    await this.write(localHeader(nameBytes, method, time, date));

    const hash = createHash('sha256');
    let crc = 0;
    let size = 0;
    let compressedSize = 0;
    const update = (chunk: Uint8Array) => {
      hash.update(chunk);
      crc = crc32(chunk, crc);
      size += chunk.length;
    };
    // Small chunks (zlib's, Docker's) are written together in one call.
    const sink = async (data: AsyncIterable<Uint8Array>) => {
      let batch: Uint8Array[] = [];
      let batchBytes = 0;
      const flush = async () => {
        await this.writeAll(batch, batchBytes);
        compressedSize += batchBytes;
        batch = [];
        batchBytes = 0;
        options.onProgress?.(this.offset);
      };
      for await (const chunk of data) {
        batch.push(chunk);
        batchBytes += chunk.length;
        if (batchBytes >= WRITE_BATCH_BYTES) await flush();
      }
      if (batchBytes) await flush();
    };
    const input =
      source instanceof Uint8Array ? Readable.from([source]) : source;
    const signal = options.signal
      ? AbortSignal.any([this.controller.signal, options.signal])
      : this.controller.signal;
    if (method === METHOD.deflate)
      await pipeline(
        input,
        new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            update(chunk);
            callback(null, chunk);
          },
        }),
        createDeflateRaw(),
        sink,
        { signal },
      );
    // Stored data is hashed as the sink takes it, without another stream hop.
    else
      await pipeline(
        input,
        async function* (data: AsyncIterable<Uint8Array>) {
          for await (const chunk of data) {
            update(chunk);
            yield chunk;
          }
        },
        sink,
        { signal },
      );

    await this.write(dataDescriptor(crc, compressedSize, size));
    this.records.push({
      name: nameBytes,
      method,
      time,
      date,
      crc,
      compressedSize,
      size,
      headerOffset,
    });
    const entry: BackupManifestEntry = {
      name,
      sha256: hash.digest('hex'),
      sizeBytes: size,
      compression: options.compression,
    };
    this.written.push(entry);
    return entry;
  }

  /** Writes `buffers` (`bytes` in total) at the current offset in as few calls as possible. */
  private async writeAll(buffers: Uint8Array[], bytes: number) {
    let pending = buffers;
    let left = bytes;
    while (left > 0) {
      const { bytesWritten } = await this.file.writev(pending, this.offset);
      this.offset += bytesWritten;
      left -= bytesWritten;
      if (left > 0) pending = remainingAfter(pending, bytesWritten);
    }
  }

  private async write(buffer: Buffer) {
    let done = 0;
    while (done < buffer.length) {
      const { bytesWritten } = await this.file.write(
        buffer,
        done,
        buffer.length - done,
        this.offset,
      );
      done += bytesWritten;
      this.offset += bytesWritten;
    }
  }

  private async closeFile() {
    if (this.fileClosed) return;
    this.fileClosed = true;
    await this.file.close();
  }

  private assertOpen() {
    if (this.state === 'open') return;
    const messages: Record<Exclude<WriterState, 'open'>, string> = {
      writing: 'Another backup entry is still being written.',
      finishing: 'The backup archive is being finished.',
      failed: 'The backup archive failed; abort it.',
      finished: 'The backup archive is already finished.',
      aborted: 'The backup archive was aborted.',
    };
    throw new Error(messages[this.state]);
  }
}

/** The buffers left after a partial write of `written` bytes. */
function remainingAfter(buffers: Uint8Array[], written: number) {
  let skip = written;
  let index = 0;
  while (skip >= buffers[index]!.length) skip -= buffers[index++]!.length;
  return [buffers[index]!.subarray(skip), ...buffers.slice(index + 1)];
}

function localHeader(name: Buffer, method: number, time: number, date: number) {
  const header = Buffer.alloc(30 + name.length + 20);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(VERSION_ZIP64, 4);
  header.writeUInt16LE(FLAGS, 6);
  header.writeUInt16LE(method, 8);
  header.writeUInt16LE(time, 10);
  header.writeUInt16LE(date, 12);
  // CRC (14) stays 0; the sizes are in the data descriptor.
  header.writeUInt32LE(MAX_32, 18);
  header.writeUInt32LE(MAX_32, 22);
  header.writeUInt16LE(name.length, 26);
  header.writeUInt16LE(20, 28);
  name.copy(header, 30);
  // Zip64 extra field with zero sizes, so readers expect 64-bit descriptor sizes.
  const extra = 30 + name.length;
  header.writeUInt16LE(0x0001, extra);
  header.writeUInt16LE(16, extra + 2);
  return header;
}

function dataDescriptor(crc: number, compressedSize: number, size: number) {
  const descriptor = Buffer.alloc(24);
  descriptor.writeUInt32LE(0x08074b50, 0);
  descriptor.writeUInt32LE(crc, 4);
  descriptor.writeBigUInt64LE(BigInt(compressedSize), 8);
  descriptor.writeBigUInt64LE(BigInt(size), 16);
  return descriptor;
}

function centralHeader(record: CentralRecord) {
  const header = Buffer.alloc(46 + record.name.length + 28);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(VERSION_MADE_BY_UNIX, 4);
  header.writeUInt16LE(VERSION_ZIP64, 6);
  header.writeUInt16LE(FLAGS, 8);
  header.writeUInt16LE(record.method, 10);
  header.writeUInt16LE(record.time, 12);
  header.writeUInt16LE(record.date, 14);
  header.writeUInt32LE(record.crc, 16);
  header.writeUInt32LE(MAX_32, 20);
  header.writeUInt32LE(MAX_32, 24);
  header.writeUInt16LE(record.name.length, 28);
  header.writeUInt16LE(28, 30);
  // Comment length, disk number and internal attributes stay 0.
  header.writeUInt32LE((FILE_MODE << 16) >>> 0, 38);
  header.writeUInt32LE(MAX_32, 42);
  record.name.copy(header, 46);
  const extra = 46 + record.name.length;
  header.writeUInt16LE(0x0001, extra);
  header.writeUInt16LE(24, extra + 2);
  header.writeBigUInt64LE(BigInt(record.size), extra + 4);
  header.writeBigUInt64LE(BigInt(record.compressedSize), extra + 12);
  header.writeBigUInt64LE(BigInt(record.headerOffset), extra + 20);
  return header;
}

function endOfCentralDirectory(
  entryCount: number,
  size: number,
  offset: number,
  zip64RecordOffset: number,
) {
  const zip64Record = Buffer.alloc(56);
  zip64Record.writeUInt32LE(0x06064b50, 0);
  zip64Record.writeBigUInt64LE(44n, 4);
  zip64Record.writeUInt16LE(VERSION_MADE_BY_UNIX, 12);
  zip64Record.writeUInt16LE(VERSION_ZIP64, 14);
  zip64Record.writeBigUInt64LE(BigInt(entryCount), 24);
  zip64Record.writeBigUInt64LE(BigInt(entryCount), 32);
  zip64Record.writeBigUInt64LE(BigInt(size), 40);
  zip64Record.writeBigUInt64LE(BigInt(offset), 48);

  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(zip64RecordOffset), 8);
  locator.writeUInt32LE(1, 16);

  const record = Buffer.alloc(22);
  record.writeUInt32LE(0x06054b50, 0);
  record.writeUInt16LE(MAX_16, 8);
  record.writeUInt16LE(MAX_16, 10);
  record.writeUInt32LE(MAX_32, 12);
  record.writeUInt32LE(MAX_32, 16);
  return Buffer.concat([zip64Record, locator, record]);
}

function dosDateTime(at: Date) {
  const year = Math.min(Math.max(at.getFullYear(), 1980), 2107);
  return {
    time:
      (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  };
}

function pathExists(path: string) {
  return access(path).then(
    () => true,
    () => false,
  );
}

async function syncDirectory(path: string) {
  const directory = await open(path, 'r').catch(() => null);
  if (!directory) return;
  await directory.sync().catch(() => undefined);
  await directory.close();
}
