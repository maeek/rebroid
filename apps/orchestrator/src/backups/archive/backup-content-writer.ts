import { Readable } from 'node:stream';
import { createDeflateRaw } from 'node:zlib';
import {
  BackupArchiveWriter,
  type BackupArchiveEntryOptions,
  type BackupArchiveEntrySource,
} from './backup-archive-writer';
import { encryptEntry } from './entry-encryption';
import {
  BACKUP_MANIFEST_ENTRY,
  ENCRYPTED_MANIFEST_ENTRY,
  serializeBackupManifest,
  serializeEncryptedHeader,
  type BackupManifestEntry,
  type NewBackupManifest,
} from './manifest';
import {
  newPassphraseKey,
  type PassphraseKdf,
  type PassphraseKeyCost,
} from './passphrase-key';
import { chain, MeasuringTransform } from './stream-chain';

/**
 * Writes a backup in the current format. With a passphrase it encrypts every
 * entry and stores it under a number, so without the passphrase the file shows
 * only what its header says.
 */
export class BackupContentWriter {
  private readonly written: BackupManifestEntry[] = [];

  private constructor(
    private readonly archive: BackupArchiveWriter,
    private readonly encryption: { key: Buffer; kdf: PassphraseKdf } | null,
  ) {}

  static async create(
    path: string,
    passphrase: string | undefined,
    cost?: PassphraseKeyCost,
  ) {
    const encryption = passphrase
      ? await newPassphraseKey(passphrase, cost)
      : null;
    return new BackupContentWriter(
      await BackupArchiveWriter.create(path),
      encryption,
    );
  }

  async addEntry(
    name: string,
    source: BackupArchiveEntrySource,
    options: BackupArchiveEntryOptions,
  ): Promise<BackupManifestEntry> {
    const entry = await this.store(
      name,
      `content/${this.written.length}`,
      source,
      options,
    );
    this.written.push(entry);
    return entry;
  }

  /** Writes the manifest and moves the finished archive into place. */
  async finish(
    fields: Omit<NewBackupManifest, 'encrypted' | 'entries'>,
    options: Omit<BackupArchiveEntryOptions, 'compression'> = {},
  ) {
    const { encryption } = this;
    const manifest: NewBackupManifest = {
      ...fields,
      encrypted: encryption !== null,
      entries: this.written,
    };
    let readable = serializeBackupManifest(manifest);
    if (encryption) {
      const { sha256 } = await this.encrypt(
        encryption.key,
        ENCRYPTED_MANIFEST_ENTRY,
        chain(Readable.from([readable]), createDeflateRaw()),
        options,
      );
      readable = serializeEncryptedHeader(manifest, {
        kdf: encryption.kdf,
        manifestSha256: sha256,
      });
    }
    await this.archive.addEntry(BACKUP_MANIFEST_ENTRY, readable, {
      ...options,
      compression: 'deflate',
    });
    return this.archive.finish();
  }

  /** Removes the partial file. */
  abort() {
    return this.archive.abort();
  }

  private async store(
    name: string,
    stored: string,
    source: BackupArchiveEntrySource,
    options: BackupArchiveEntryOptions,
  ): Promise<BackupManifestEntry> {
    if (!this.encryption) return this.archive.addEntry(name, source, options);
    const { compression } = options;
    const measured = new MeasuringTransform();
    const input =
      source instanceof Uint8Array
        ? Readable.from([Buffer.from(source)])
        : Readable.from(source);
    await this.encrypt(
      this.encryption.key,
      stored,
      compression === 'deflate'
        ? chain(input, measured, createDeflateRaw())
        : chain(input, measured),
      options,
    );
    return {
      name,
      sha256: measured.sha256(),
      sizeBytes: measured.sizeBytes,
      compression,
      stored,
    };
  }

  private encrypt(
    key: Buffer,
    stored: string,
    content: Readable,
    options: Omit<BackupArchiveEntryOptions, 'compression'>,
  ) {
    return this.archive.addEntry(
      stored,
      chain(content, encryptEntry(key, stored)),
      { ...options, compression: 'store' },
    );
  }
}
