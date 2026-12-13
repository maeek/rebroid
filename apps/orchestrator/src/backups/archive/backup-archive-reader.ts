import { createHash } from 'node:crypto';
import {
  addAbortSignal,
  Transform,
  type Readable,
  type Writable,
} from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl, { type Entry, type ZipFile } from 'yauzl';
import { BackupArchiveError } from './backup-archive-error';
import {
  BACKUP_MANIFEST_ENTRY,
  readBackupManifest,
  type BackupEntryCompression,
  type BackupManifest,
} from './manifest';

export interface BackupArchiveEntryInfo {
  name: string;
  compression: BackupEntryCompression;
  /** Uncompressed size. */
  sizeBytes: number;
  compressedSizeBytes: number;
}

const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;
const COMPRESSION_BY_METHOD: Partial<Record<number, BackupEntryCompression>> = {
  0: 'store',
  8: 'deflate',
};

/**
 * Reads a backup archive. Opening lists and checks the entries; nothing is
 * trusted until verify() has checked every entry against the manifest.
 * Damage and unexpected content are reported as BackupArchiveError.
 */
export class BackupArchiveReader {
  private constructor(
    private readonly zip: ZipFile,
    private readonly byName: ReadonlyMap<string, Entry>,
    readonly entries: readonly BackupArchiveEntryInfo[],
  ) {}

  static async open(path: string): Promise<BackupArchiveReader> {
    let zip: ZipFile;
    try {
      zip = await yauzl.openPromise(path, {
        lazyEntries: true,
        autoClose: false,
        strictFileNames: true,
      });
    } catch (error) {
      throw asArchiveError(
        error,
        'The backup file is not a readable zip archive',
      );
    }
    try {
      const byName = new Map<string, Entry>();
      const entries: BackupArchiveEntryInfo[] = [];
      for await (const entry of zip.eachEntry()) {
        const compression = COMPRESSION_BY_METHOD[entry.compressionMethod];
        if (!compression || entry.isEncrypted() || entry.fileName.endsWith('/'))
          throw invalid(
            `The backup archive has an unsupported entry ${entry.fileName}.`,
          );
        if (byName.has(entry.fileName))
          throw invalid(`The backup archive has ${entry.fileName} twice.`);
        byName.set(entry.fileName, entry);
        entries.push({
          name: entry.fileName,
          compression,
          sizeBytes: entry.uncompressedSize,
          compressedSizeBytes: entry.compressedSize,
        });
      }
      return new BackupArchiveReader(zip, byName, entries);
    } catch (error) {
      zip.close();
      throw asArchiveError(error, 'The backup archive is damaged');
    }
  }

  /** Streams an entry's uncompressed content. Destroying the stream stops the read. */
  async openEntry(name: string, signal?: AbortSignal): Promise<Readable> {
    const entry = this.byName.get(name);
    if (!entry) throw invalid(`The backup archive has no entry ${name}.`);
    let stream: Readable;
    try {
      stream = await this.zip.openReadStreamPromise(entry);
    } catch (error) {
      throw asArchiveError(error, `The backup entry ${name} is damaged`);
    }
    return signal ? addAbortSignal(signal, stream) : stream;
  }

  /** Reads a small entry into memory. */
  async readEntry(name: string, maxBytes: number): Promise<Buffer> {
    const entry = this.byName.get(name);
    if (entry && entry.uncompressedSize > maxBytes)
      throw invalid(`The backup entry ${name} is too large.`);
    const stream = await this.openEntry(name);
    const chunks: Buffer[] = [];
    try {
      for await (const chunk of stream) chunks.push(chunk as Buffer);
    } catch (error) {
      throw asArchiveError(error, `The backup entry ${name} is damaged`);
    }
    return Buffer.concat(chunks);
  }

  async readManifest(): Promise<BackupManifest> {
    if (!this.byName.has(BACKUP_MANIFEST_ENTRY))
      throw invalid('The backup archive has no manifest.');
    return readBackupManifest(
      await this.readEntry(BACKUP_MANIFEST_ENTRY, MAX_MANIFEST_BYTES),
    );
  }

  /**
   * Checks without reading any data that the archive holds exactly the
   * manifest's entries, with their compression and sizes.
   */
  checkListing(manifest: BackupManifest) {
    const listed = new Set(manifest.entries.map(({ name }) => name));
    const present = new Map(this.entries.map((entry) => [entry.name, entry]));
    for (const { name } of this.entries)
      if (name !== BACKUP_MANIFEST_ENTRY && !listed.has(name))
        throw invalid(`The backup archive has an unlisted entry ${name}.`);
    for (const expected of manifest.entries) {
      const actual = present.get(expected.name);
      if (!actual)
        throw invalid(`The backup archive is missing ${expected.name}.`);
      if (
        actual.compression !== expected.compression ||
        actual.sizeBytes !== expected.sizeBytes
      )
        throw invalid(
          `The backup entry ${expected.name} does not match the manifest.`,
        );
    }
  }

  /**
   * Checks that the archive holds exactly the manifest's entries, with their
   * compression, sizes and SHA-256 checksums. Entries `extract` returns a
   * sink for are written there in the same pass, so nothing is read twice;
   * their content is only trustworthy once verify() resolves.
   */
  async verify(
    manifest: BackupManifest,
    options: {
      signal?: AbortSignal;
      /** Called with the uncompressed bytes checked so far. */
      onProgress?: (bytesVerified: number) => void;
      extract?: (name: string) => Promise<Writable | null>;
    } = {},
  ): Promise<void> {
    this.checkListing(manifest);
    let verified = 0;
    for (const expected of manifest.entries) {
      options.signal?.throwIfAborted();
      const hash = createHash('sha256');
      const stream = await this.openEntry(expected.name, options.signal);
      const sink = (await options.extract?.(expected.name)) ?? null;
      const measure = (chunk: Buffer) => {
        hash.update(chunk);
        verified += chunk.length;
        options.onProgress?.(verified);
      };
      try {
        if (sink)
          await pipeline(
            stream,
            new Transform({
              transform(chunk: Buffer, _encoding, callback) {
                measure(chunk);
                callback(null, chunk);
              },
            }),
            sink,
          );
        else for await (const chunk of stream) measure(chunk as Buffer);
      } catch (error) {
        stream.destroy();
        sink?.destroy();
        options.signal?.throwIfAborted();
        throw asArchiveError(
          error,
          `The backup entry ${expected.name} is damaged`,
        );
      }
      if (hash.digest('hex') !== expected.sha256)
        throw new BackupArchiveError(
          'checksum_mismatch',
          `The checksum of ${expected.name} does not match the manifest.`,
          { entry: expected.name },
        );
    }
  }

  /** Reads a small entry into memory and checks it against the manifest's checksum. */
  async readVerifiedEntry(
    manifest: BackupManifest,
    name: string,
    maxBytes: number,
  ): Promise<Buffer> {
    const expected = manifest.entries.find((entry) => entry.name === name);
    if (!expected) throw invalid(`The backup manifest does not list ${name}.`);
    const content = await this.readEntry(name, maxBytes);
    if (createHash('sha256').update(content).digest('hex') !== expected.sha256)
      throw new BackupArchiveError(
        'checksum_mismatch',
        `The checksum of ${name} does not match the manifest.`,
        { entry: name },
      );
    return content;
  }

  close() {
    this.zip.close();
  }
}

function invalid(message: string) {
  return new BackupArchiveError('archive_invalid', message);
}

/** Keeps file system errors (missing file, permissions) as they are; anything else is damage. */
function asArchiveError(error: unknown, context: string) {
  if (error instanceof BackupArchiveError) return error;
  if (
    error instanceof Error &&
    typeof (error as NodeJS.ErrnoException).code === 'string'
  )
    return error;
  const reason = error instanceof Error ? error.message : String(error);
  return invalid(`${context}: ${reason}`);
}
