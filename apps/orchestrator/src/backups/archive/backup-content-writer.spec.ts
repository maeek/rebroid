import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import yauzl from 'yauzl';
import { BackupArchiveReader } from './backup-archive-reader';
import { BackupArchiveWriter } from './backup-archive-writer';
import { BackupContentWriter } from './backup-content-writer';
import { ENCRYPTED_CHUNK_BYTES } from './entry-encryption';
import {
  PassphraseRequiredError,
  WrongPassphraseError,
} from './passphrase-key';

const passphrase = 'correct horse battery staple';
const cost = { N: 1024, r: 8, p: 1 };
const secret = 'the accounts of this Rebroid';

let directory: string;
let path: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-backup-content-'));
  path = join(directory, 'backup.zip');
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function writeBackup(
  entries: Record<string, Buffer>,
  withPassphrase: string | undefined = passphrase,
  target = path,
) {
  const writer = await BackupContentWriter.create(target, withPassphrase, cost);
  await writer.addEntry('web/web.sqlite', Buffer.from(secret), {
    compression: 'deflate',
  });
  await writer.addEntry('secrets.sealed', Buffer.from('{}'), {
    compression: 'store',
  });
  for (const [name, content] of Object.entries(entries))
    await writer.addEntry(name, Readable.from([content]), {
      compression: 'store',
    });
  await writer.finish({
    rebroidVersion: 'v1.1.0',
    createdAt: '2026-12-30T10:00:00.000Z',
    web: { schemaVersion: 9 },
    orchestrator: { migrations: [] },
    includeUploads: true,
    secretsContents: ['mfaKey'],
    apks: [],
    buildFiles: [],
    definitions: { files: [], gaps: [] },
  });
}

const withReader = async <T>(
  use: (reader: BackupArchiveReader) => Promise<T>,
  source = path,
) => {
  const reader = await BackupArchiveReader.open(source);
  try {
    return await use(reader);
  } finally {
    reader.close();
  }
};

/** Copies the archive as it is stored, with changed entries. */
async function rewrite(
  change: (stored: Map<string, Buffer>) => void,
  target = path,
) {
  const stored = new Map<string, Buffer>();
  const file = await yauzl.openPromise(target, { autoClose: false });
  for await (const entry of file.eachEntry())
    stored.set(
      entry.fileName,
      await buffer(await file.openReadStreamPromise(entry)),
    );
  file.close();
  change(stored);
  await rm(target);
  const writer = await BackupArchiveWriter.create(target);
  for (const [name, content] of stored)
    await writer.addEntry(name, content, {
      compression: name === 'manifest.json' ? 'deflate' : 'store',
    });
  await writer.finish();
}

const check = (reader: BackupArchiveReader) =>
  reader.unlock({ passphrase }).then((manifest) => reader.verify(manifest));

describe('backup content', () => {
  it('shows nothing but its header without the passphrase', async () => {
    await writeBackup({ 'apks/my-bank.apk': Buffer.from('bank app') });

    const file = await readFile(path);
    for (const text of [secret, 'my-bank', 'web.sqlite', 'bank app'])
      expect(file.includes(text)).toBe(false);
    await withReader(async (reader) => {
      await expect(reader.describe()).resolves.toMatchObject({
        encrypted: true,
        header: { formatVersion: 3, rebroidVersion: 'v1.1.0' },
      });
      await expect(reader.unlock()).rejects.toThrow(PassphraseRequiredError);
      await expect(
        reader.unlock({ passphrase: 'another passphrase' }),
      ).rejects.toThrow(WrongPassphraseError);
    });
  });

  it.each([
    0,
    1,
    ENCRYPTED_CHUNK_BYTES - 1,
    ENCRYPTED_CHUNK_BYTES,
    ENCRYPTED_CHUNK_BYTES + 1,
    2 * ENCRYPTED_CHUNK_BYTES,
  ])('brings back an entry of %i bytes', async (size) => {
    const content = Buffer.alloc(size, 'rebroid');
    await writeBackup({ 'apks/a.apk': content });

    await withReader(async (reader) => {
      const manifest = await reader.unlock({ passphrase });
      await reader.verify(manifest);
      expect((await reader.readEntry('apks/a.apk', size)).equals(content)).toBe(
        true,
      );
      expect(await reader.readEntry('web/web.sqlite', 100)).toEqual(
        Buffer.from(secret),
      );
    });
  });

  it('opens again with the key of an earlier unlock', async () => {
    await writeBackup({});
    const key = await withReader(async (reader) => {
      await reader.unlock({ passphrase });
      return reader.key!;
    });

    await withReader(async (reader) => {
      await reader.unlock({ key });
      expect(await reader.readEntry('web/web.sqlite', 100)).toEqual(
        Buffer.from(secret),
      );
    });
  });

  it('is readable as it is without a passphrase', async () => {
    await writeBackup({}, '');
    await withReader(async (reader) => {
      expect(reader.entries.map(({ name }) => name)).toEqual([
        'web/web.sqlite',
        'secrets.sealed',
        'manifest.json',
      ]);
      await reader.verify(await reader.unlock());
      expect(reader.key).toBeNull();
    });
  });

  // content/2 and content/3 are the two entries added here, in two chunks each.
  const two = {
    'apks/a.apk': Buffer.alloc(ENCRYPTED_CHUNK_BYTES + 10, 'a'),
    'apks/b.apk': Buffer.alloc(ENCRYPTED_CHUNK_BYTES + 10, 'b'),
  };
  const sealedChunk = ENCRYPTED_CHUNK_BYTES + 16;

  it.each<[string, (stored: Map<string, Buffer>) => void]>([
    [
      'changed',
      (stored) => {
        const entry = stored.get('content/2')!;
        entry[entry.length - 20]! ^= 1;
      },
    ],
    [
      'cut off at a chunk',
      (stored) =>
        stored.set(
          'content/2',
          stored.get('content/2')!.subarray(0, 16 + sealedChunk),
        ),
    ],
    ['emptied', (stored) => stored.set('content/2', Buffer.alloc(0))],
    [
      'swapped with another',
      (stored) => {
        const [first, second] = ['content/2', 'content/3'].map((name) =>
          stored.get(name)!,
        );
        stored.set('content/2', second!).set('content/3', first!);
      },
    ],
    [
      'rebuilt from its chunks in another order',
      (stored) => {
        const entry = stored.get('content/2')!;
        stored.set(
          'content/2',
          Buffer.concat([
            entry.subarray(0, 16),
            entry.subarray(16 + sealedChunk),
            entry.subarray(16, 16 + sealedChunk),
          ]),
        );
      },
    ],
    ['removed', (stored) => void stored.delete('content/2')],
    ['added to', (stored) => void stored.set('content/9', Buffer.from('x'))],
  ])('refuses a backup with an entry %s', async (_change, change) => {
    await writeBackup(two);
    await rewrite(change);
    await withReader(async (reader) => {
      await expect(check(reader)).rejects.toMatchObject({
        name: 'BackupArchiveError',
        code: 'archive_invalid',
      });
    });
  });

  it('tells a damaged manifest from a wrong passphrase', async () => {
    await writeBackup({});
    await rewrite((stored) => {
      stored.get('content/manifest')![20]! ^= 1;
    });
    await withReader((reader) =>
      expect(check(reader)).rejects.toMatchObject({
        code: 'checksum_mismatch',
      }),
    );
  });

  it('refuses a header that names another release than the content', async () => {
    await writeBackup({});
    await rewrite((stored) => {
      const header = stored.get('manifest.json')!.toString();
      stored.set(
        'manifest.json',
        Buffer.from(header.replace('v1.1.0', 'v1.0.0')),
      );
    });
    await withReader((reader) =>
      expect(check(reader)).rejects.toMatchObject({ code: 'archive_invalid' }),
    );
  });

  it('passes on a failing source and leaves no file behind', async () => {
    const writer = await BackupContentWriter.create(path, passphrase, cost);
    const failing = Readable.from(
      (async function* () {
        yield Buffer.from('start');
        throw new Error('disk gone');
      })(),
    );
    await expect(
      writer.addEntry('web/web.sqlite', failing, { compression: 'deflate' }),
    ).rejects.toThrow('disk gone');
    await writer.abort();
    await expect(readFile(`${path}.partial`)).rejects.toThrow('ENOENT');
  });

  it('stops when the backup is cancelled', async () => {
    const writer = await BackupContentWriter.create(path, passphrase, cost);
    const controller = new AbortController();
    const endless = Readable.from(
      (async function* () {
        for (;;) {
          yield Buffer.alloc(64 * 1024);
          controller.abort(new Error('cancelled'));
        }
      })(),
    );
    await expect(
      writer.addEntry('web/web.sqlite', endless, {
        compression: 'store',
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    await writer.abort();
    expect(endless.destroyed).toBe(true);
  });

  it('has a key of its own, also with the same passphrase', async () => {
    const other = join(directory, 'other.zip');
    await writeBackup({});
    await writeBackup({}, passphrase, other);
    const keyOf = (source: string) =>
      withReader(async (reader) => {
        await reader.unlock({ passphrase });
        return reader.key!.toString('hex');
      }, source);
    expect(await keyOf(path)).not.toBe(await keyOf(other));
  });
});
