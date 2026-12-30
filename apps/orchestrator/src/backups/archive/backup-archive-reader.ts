import { createHash } from 'node:crypto';
import {
  addAbortSignal,
  Readable,
  Transform,
  type Writable,
} from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createInflateRaw } from 'node:zlib';
import yauzl, { type Entry, type ZipFile } from 'yauzl';
import { BackupArchiveError } from './backup-archive-error';
import { decryptEntry, EntryDecryptionError } from './entry-encryption';
import {
  BACKUP_MANIFEST_ENTRY,
  ENCRYPTED_MANIFEST_ENTRY,
  readBackupDescription,
  readEncryptedManifest,
  type BackupDescription,
  type BackupEntryCompression,
  type BackupManifest,
  type BackupManifestEntry,
  type EncryptedBackupHeader,
} from './manifest';
import {
  derivePassphraseKey,
  PassphraseRequiredError,
  WrongPassphraseError,
} from './passphrase-key';
import { chain } from './stream-chain';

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

/** Opens an encrypted backup: its passphrase, or the key that an earlier unlock derived from it. */
export type BackupCredentials = { passphrase?: string } | { key: Buffer };

/**
 * Reads a backup archive of any format. Opening lists and checks the entries,
 * describe() says what is readable without a passphrase, and unlock() gives the
 * manifest, after which entries go by the names in it, encrypted or not.
 * Nothing is trusted until verify() has checked every entry against the
 * manifest. Damage and unexpected content are reported as BackupArchiveError.
 */
export class BackupArchiveReader {
  private encryption: {
    key: Buffer;
    entries: ReadonlyMap<string, BackupManifestEntry>;
  } | null = null;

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

  /** The key of an unlocked encrypted backup, which opens it again without the passphrase. */
  get key() {
    return this.encryption?.key ?? null;
  }

  /** What manifest.json says. */
  async describe(): Promise<BackupDescription> {
    if (!this.byName.has(BACKUP_MANIFEST_ENTRY))
      throw invalid('The backup archive has no manifest.');
    return readBackupDescription(
      await this.collect(BACKUP_MANIFEST_ENTRY, MAX_MANIFEST_BYTES),
    );
  }

  /**
   * Reads the manifest. An encrypted backup needs its passphrase or key: this
   * throws PassphraseRequiredError without one and WrongPassphraseError when it
   * does not open the backup. A backup that is not encrypted ignores it.
   */
  async unlock(credentials: BackupCredentials = {}): Promise<BackupManifest> {
    const description = await this.describe();
    if (!description.encrypted) return description.manifest;
    const { header } = description;
    const sealed = await this.collect(
      ENCRYPTED_MANIFEST_ENTRY,
      MAX_MANIFEST_BYTES,
    );
    // Checked first, so damage is not mistaken for a wrong passphrase.
    if (sha256Of(sealed) !== header.manifestSha256)
      throw checksumMismatch(ENCRYPTED_MANIFEST_ENTRY);
    const key = await backupKey(credentials, header);
    const manifest = readEncryptedManifest(
      await readStream(
        contentOf(
          Readable.from([sealed]),
          key,
          ENCRYPTED_MANIFEST_ENTRY,
          'deflate',
        ),
        MAX_MANIFEST_BYTES,
        ENCRYPTED_MANIFEST_ENTRY,
      ).catch((error: unknown) => {
        throw error instanceof EntryDecryptionError
          ? new WrongPassphraseError()
          : error;
      }),
      header,
    );
    this.encryption = {
      key,
      entries: new Map(manifest.entries.map((entry) => [entry.name, entry])),
    };
    return manifest;
  }

  /** Streams an entry's plain content. Destroying the stream stops the read. */
  async openEntry(name: string, signal?: AbortSignal): Promise<Readable> {
    if (!this.encryption) return this.openStored(name, signal);
    const entry = this.encryption.entries.get(name);
    if (!entry?.stored)
      throw invalid(`The backup archive has no entry ${name}.`);
    const content = contentOf(
      await this.openStored(entry.stored),
      this.encryption.key,
      entry.stored,
      entry.compression,
    );
    return signal ? addAbortSignal(signal, content) : content;
  }

  /** Streams what the zip holds under a name. */
  private async openStored(
    name: string,
    signal?: AbortSignal,
  ): Promise<Readable> {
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
    return readStream(await this.openEntry(name), maxBytes, name);
  }

  private async collect(storedName: string, maxBytes: number) {
    return readStream(await this.openStored(storedName), maxBytes, storedName);
  }

  /**
   * Checks without reading any data that the archive holds exactly the
   * manifest's entries, with their compression and sizes.
   */
  checkListing(manifest: BackupManifest) {
    const listed = new Set(
      manifest.entries.map(({ name, stored }) => stored ?? name),
    );
    listed.add(BACKUP_MANIFEST_ENTRY);
    if (manifest.encrypted) listed.add(ENCRYPTED_MANIFEST_ENTRY);
    const present = new Map(this.entries.map((entry) => [entry.name, entry]));
    for (const { name } of this.entries)
      if (!listed.has(name))
        throw invalid(`The backup archive has an unlisted entry ${name}.`);
    for (const expected of manifest.entries) {
      const actual = present.get(expected.stored ?? expected.name);
      if (!actual)
        throw invalid(`The backup archive is missing ${expected.name}.`);
      // An encrypted entry shows neither; its content is checked when it is read.
      if (expected.stored) continue;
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
      let sizeBytes = 0;
      const measure = (chunk: Buffer) => {
        sizeBytes += chunk.length;
        // Compressed data must not grow past what the space was checked for.
        if (sizeBytes > expected.sizeBytes)
          throw invalid(
            `The backup entry ${expected.name} does not match the manifest.`,
          );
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
                try {
                  measure(chunk);
                } catch (error) {
                  callback(error as Error);
                  return;
                }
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
        throw checksumMismatch(expected.name);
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
    const content = await this.readEntry(name, maxBytes).catch(
      (error: unknown) => {
        throw asArchiveError(error, `The backup entry ${name} is damaged`);
      },
    );
    if (sha256Of(content) !== expected.sha256) throw checksumMismatch(name);
    return content;
  }

  close() {
    this.zip.close();
  }
}

/** The key a passphrase gives, or the one it gave before. */
async function backupKey(
  credentials: BackupCredentials,
  { kdf }: EncryptedBackupHeader,
) {
  if ('key' in credentials) return credentials.key;
  if (!credentials.passphrase) throw new PassphraseRequiredError();
  try {
    return await derivePassphraseKey(credentials.passphrase, kdf);
  } catch (error) {
    throw invalid((error as Error).message);
  }
}

/** The plain content of an encrypted entry. */
const contentOf = (
  stored: Readable,
  key: Buffer,
  storedName: string,
  compression: BackupEntryCompression,
) =>
  compression === 'deflate'
    ? chain(stored, decryptEntry(key, storedName), createInflateRaw())
    : chain(stored, decryptEntry(key, storedName));

async function readStream(stream: Readable, maxBytes: number, name: string) {
  const chunks: Buffer[] = [];
  let sizeBytes = 0;
  try {
    for await (const chunk of stream as AsyncIterable<Buffer>) {
      sizeBytes += chunk.length;
      if (sizeBytes > maxBytes)
        throw invalid(`The backup entry ${name} is too large.`);
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof EntryDecryptionError) throw error;
    throw asArchiveError(error, `The backup entry ${name} is damaged`);
  }
  return Buffer.concat(chunks);
}

const sha256Of = (content: Buffer) =>
  createHash('sha256').update(content).digest('hex');

const checksumMismatch = (entry: string) =>
  new BackupArchiveError(
    'checksum_mismatch',
    `The checksum of ${entry} does not match the manifest.`,
    { entry },
  );

function invalid(message: string) {
  return new BackupArchiveError('archive_invalid', message);
}

/** Keeps file system errors (missing file, permissions) as they are; anything else, also what zlib refuses, is damage. */
function asArchiveError(error: unknown, context: string) {
  if (error instanceof BackupArchiveError) return error;
  const code = error instanceof Error && (error as NodeJS.ErrnoException).code;
  if (typeof code === 'string' && !code.startsWith('Z_')) return error;
  const reason = error instanceof Error ? error.message : String(error);
  return invalid(`${context}: ${reason}`);
}
