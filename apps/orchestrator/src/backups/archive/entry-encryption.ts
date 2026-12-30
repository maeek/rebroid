import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import { Transform, type TransformCallback } from 'node:stream';

/**
 * How format 3 stores an entry of an encrypted backup: 16 random bytes, then
 * chunks of 1 MiB, each sealed with AES-256-GCM and followed by its tag. The
 * key of an entry comes from the backup's key, those random bytes and the
 * entry's stored name, so an entry opens only under its own name. A chunk's
 * nonce counts the chunks and marks the last one, so no chunk can be moved,
 * left out or added. Every chunk is authenticated before it is passed on.
 */
const SALT_BYTES = 16;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
export const ENCRYPTED_CHUNK_BYTES = 1024 * 1024;

/** An entry that does not authenticate: damaged, cut off, moved, or sealed with another key. */
export class EntryDecryptionError extends Error {
  override name = 'EntryDecryptionError';
  constructor() {
    super('It could not be decrypted.');
  }
}

const entryKey = (key: Buffer, salt: Buffer, name: string) =>
  Buffer.from(
    hkdfSync('sha256', key, salt, `rebroid-backup/3 ${name}`, KEY_BYTES),
  );

const chunkNonce = (index: number, last: boolean) => {
  const nonce = Buffer.alloc(12);
  nonce.writeUIntBE(index, 5, 6);
  nonce[11] = last ? 1 : 0;
  return nonce;
};

/** Cuts a stream into pieces of one size. The last piece holds what is left, which may be nothing. */
abstract class ChunkTransform extends Transform {
  private pending: Buffer[] = [];
  private pendingBytes = 0;
  private index = 0;

  protected constructor(private readonly pieceBytes: number) {
    super();
  }

  protected abstract convert(
    piece: Buffer,
    index: number,
    last: boolean,
  ): Buffer;

  override _transform(
    data: Buffer,
    _encoding: BufferEncoding,
    callback: TransformCallback,
  ) {
    this.pending.push(data);
    this.pendingBytes += data.length;
    // One byte more has to be there to know that a piece is not the last.
    if (this.pendingBytes > this.pieceBytes) {
      const joined = Buffer.concat(this.pending);
      let start = 0;
      try {
        for (
          ;
          joined.length - start > this.pieceBytes;
          start += this.pieceBytes
        )
          this.push(
            this.convert(
              joined.subarray(start, start + this.pieceBytes),
              this.index++,
              false,
            ),
          );
      } catch (error) {
        callback(error as Error);
        return;
      }
      this.pending = [joined.subarray(start)];
      this.pendingBytes = joined.length - start;
    }
    callback();
  }

  override _flush(callback: TransformCallback) {
    try {
      this.push(this.convert(Buffer.concat(this.pending), this.index, true));
      callback();
    } catch (error) {
      callback(error as Error);
    }
  }
}

class EntryEncryptor extends ChunkTransform {
  private readonly key: Buffer;

  constructor(key: Buffer, name: string) {
    super(ENCRYPTED_CHUNK_BYTES);
    const salt = randomBytes(SALT_BYTES);
    this.key = entryKey(key, salt, name);
    this.push(salt);
  }

  protected convert(piece: Buffer, index: number, last: boolean) {
    const cipher = createCipheriv(
      'aes-256-gcm',
      this.key,
      chunkNonce(index, last),
    );
    return Buffer.concat([
      cipher.update(piece),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
  }
}

class EntryDecryptor extends ChunkTransform {
  private salt = Buffer.alloc(0);
  private entryKey: Buffer | null = null;

  constructor(
    private readonly key: Buffer,
    private readonly name: string,
  ) {
    super(ENCRYPTED_CHUNK_BYTES + TAG_BYTES);
  }

  override _transform(
    data: Buffer,
    encoding: BufferEncoding,
    callback: TransformCallback,
  ) {
    let rest = data;
    if (!this.entryKey) {
      this.salt = Buffer.concat([this.salt, data]);
      if (this.salt.length < SALT_BYTES) {
        callback();
        return;
      }
      rest = this.salt.subarray(SALT_BYTES);
      this.entryKey = entryKey(
        this.key,
        this.salt.subarray(0, SALT_BYTES),
        this.name,
      );
    }
    super._transform(rest, encoding, callback);
  }

  protected convert(piece: Buffer, index: number, last: boolean) {
    if (!this.entryKey || piece.length < TAG_BYTES)
      throw new EntryDecryptionError();
    const sealed = piece.length - TAG_BYTES;
    const decipher = createDecipheriv(
      'aes-256-gcm',
      this.entryKey,
      chunkNonce(index, last),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAuthTag(piece.subarray(sealed));
    try {
      return Buffer.concat([
        decipher.update(piece.subarray(0, sealed)),
        decipher.final(),
      ]);
    } catch {
      throw new EntryDecryptionError();
    }
  }
}

export const encryptEntry = (key: Buffer, name: string): Transform =>
  new EntryEncryptor(key, name);

export const decryptEntry = (key: Buffer, name: string): Transform =>
  new EntryDecryptor(key, name);
