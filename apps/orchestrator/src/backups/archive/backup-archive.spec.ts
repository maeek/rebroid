import { mkdtemp, open, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { BackupArchiveError } from './backup-archive-error';
import { BackupArchiveReader } from './backup-archive-reader';
import { BackupArchiveWriter } from './backup-archive-writer';
import { DEFAULT_BACKUP_OPTIONS } from './backup-options';
import { type BackupManifestEntry } from './manifest';
import { manifestJson, releasedManifest } from './testing/released-formats';

const HELLO_SHA256 =
  '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824';

let directory: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-backup-archive-'));
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function archivePath() {
  return join(directory, 'rebroid-backup-20261213T100000Z.zip');
}

function chunks(...parts: string[]) {
  return Readable.from(parts.map((part) => Buffer.from(part)));
}

async function readAll(stream: Readable) {
  const parts: Buffer[] = [];
  for await (const chunk of stream) parts.push(chunk as Buffer);
  return Buffer.concat(parts);
}

type ReleasedManifest = ReturnType<typeof releasedManifest>;

function manifestFor(entries: BackupManifestEntry[]): ReleasedManifest {
  return releasedManifest({
    rebroidVersion: 'v0.8.0',
    createdAt: '2026-12-13T10:00:00.000Z',
    web: { schemaVersion: 7 },
    orchestrator: { migrations: [] },
    options: DEFAULT_BACKUP_OPTIONS,
    secrets: {
      entry: 'secrets.sealed',
      protection: 'passphrase',
      contents: ['mfaKey'],
      kdf: { name: 'scrypt', N: 1024, r: 8, p: 1, salt: 'c2FsdA==' },
      cipher: 'aes-256-gcm',
    },
    entries,
    apks: [],
    volumes: [],
    skippedDevices: [],
  });
}

/** Writes a backup with a manifest, optionally editing the manifest first. */
async function writeBackup(
  edit: (manifest: ReleasedManifest) => void = () => undefined,
) {
  const writer = await BackupArchiveWriter.create(archivePath());
  await writer.addEntry('web/web.sqlite', chunks('SQLite ', 'format 3'), {
    compression: 'deflate',
  });
  await writer.addEntry('secrets.sealed', Buffer.from('hello'), {
    compression: 'store',
  });
  const manifest = manifestFor([...writer.entries]);
  edit(manifest);
  await writer.addEntry('manifest.json', manifestJson(manifest), {
    compression: 'deflate',
  });
  await writer.finish();
  return manifest;
}

async function expectArchiveError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(BackupArchiveError);
  expect((error as BackupArchiveError).code).toBe(code);
  return error as BackupArchiveError;
}

describe('backup archive', () => {
  it('stores and deflates entries from streams, recording their checksums', async () => {
    const compressible = 'abcdefgh'.repeat(10_000);
    const writer = await BackupArchiveWriter.create(archivePath());

    await expect(
      writer.addEntry('secrets.sealed', chunks('he', 'llo'), {
        compression: 'store',
      }),
    ).resolves.toEqual({
      name: 'secrets.sealed',
      sha256: HELLO_SHA256,
      sizeBytes: 5,
      compression: 'store',
    });
    await writer.addEntry('web/web.sqlite', chunks(compressible), {
      compression: 'deflate',
    });
    await writer.addEntry('web/device-icons/empty.png', Buffer.alloc(0), {
      compression: 'deflate',
    });
    expect(writer.entries.map(({ name }) => name)).toEqual([
      'secrets.sealed',
      'web/web.sqlite',
      'web/device-icons/empty.png',
    ]);
    const finished = await writer.finish();
    expect(finished).toEqual({
      path: archivePath(),
      sizeBytes: (await stat(archivePath())).size,
    });

    const reader = await BackupArchiveReader.open(archivePath());
    try {
      expect(reader.entries).toEqual([
        {
          name: 'secrets.sealed',
          compression: 'store',
          sizeBytes: 5,
          compressedSizeBytes: 5,
        },
        {
          name: 'web/web.sqlite',
          compression: 'deflate',
          sizeBytes: compressible.length,
          compressedSizeBytes: expect.any(Number),
        },
        {
          name: 'web/device-icons/empty.png',
          compression: 'deflate',
          sizeBytes: 0,
          compressedSizeBytes: expect.any(Number),
        },
      ]);
      expect(reader.entries[1].compressedSizeBytes).toBeLessThan(1_000);
      await expect(reader.readEntry('secrets.sealed', 100)).resolves.toEqual(
        Buffer.from('hello'),
      );
      await expect(
        readAll(await reader.openEntry('web/web.sqlite')),
      ).resolves.toEqual(Buffer.from(compressible));
      await expect(
        reader.readEntry('web/device-icons/empty.png', 100),
      ).resolves.toEqual(Buffer.alloc(0));
      await expect(reader.readEntry('web/web.sqlite', 100)).rejects.toThrow(
        'too large',
      );
      await expectArchiveError(
        reader.openEntry('missing.txt'),
        'archive_invalid',
      );
    } finally {
      reader.close();
    }
  });

  it('writes to a private .partial file and renames it when finished', async () => {
    const writer = await BackupArchiveWriter.create(archivePath());
    await writer.addEntry('secrets.sealed', Buffer.from('hello'), {
      compression: 'store',
    });
    expect(await readdir(directory)).toEqual([
      'rebroid-backup-20261213T100000Z.zip.partial',
    ]);
    expect((await stat(`${archivePath()}.partial`)).mode & 0o777).toBe(0o600);
    expect(writer.bytesWritten).toBeGreaterThan(5);

    await writer.finish();
    expect(await readdir(directory)).toEqual([
      'rebroid-backup-20261213T100000Z.zip',
    ]);
    expect((await stat(archivePath())).mode & 0o777).toBe(0o600);
  });

  it('refuses to overwrite an existing backup', async () => {
    await writeBackup();
    const writer = await BackupArchiveWriter.create(archivePath());
    await expect(writer.finish()).rejects.toThrow('already exists');
    await writer.abort();
    expect(await readdir(directory)).toEqual([
      'rebroid-backup-20261213T100000Z.zip',
    ]);
  });

  it('rejects repeated and unsafe entry names', async () => {
    const writer = await BackupArchiveWriter.create(archivePath());
    try {
      await writer.addEntry('a.txt', Buffer.from('a'), {
        compression: 'store',
      });
      await expect(
        writer.addEntry('a.txt', Buffer.from('b'), { compression: 'store' }),
      ).rejects.toThrow('already');
      await expect(
        writer.addEntry('../a.txt', Buffer.from('b'), { compression: 'store' }),
      ).rejects.toThrow('name');
    } finally {
      await writer.abort();
    }
  });

  it('leaves no file when aborted', async () => {
    const writer = await BackupArchiveWriter.create(archivePath());
    await writer.addEntry('secrets.sealed', Buffer.from('hello'), {
      compression: 'store',
    });
    await writer.abort();
    await writer.abort();
    expect(await readdir(directory)).toEqual([]);
    await expect(writer.finish()).rejects.toThrow('aborted');
  });

  it('stops a streaming entry and leaves no file when aborted mid-entry', async () => {
    const writer = await BackupArchiveWriter.create(archivePath());
    let produced = 0;
    const endless = new Readable({
      read() {
        produced += 1;
        this.push(Buffer.alloc(64 * 1024, 1));
      },
    });
    const adding = writer.addEntry('volumes/0.tar.zst', endless, {
      compression: 'store',
    });
    while (produced < 10) await new Promise((resolve) => setImmediate(resolve));

    await writer.abort();
    await expect(adding).rejects.toThrow();
    expect(endless.destroyed).toBe(true);
    expect(await readdir(directory)).toEqual([]);
  });

  it('cancels an entry when its signal aborts', async () => {
    const writer = await BackupArchiveWriter.create(archivePath());
    const controller = new AbortController();
    const endless = new Readable({
      read() {
        this.push(Buffer.alloc(1024));
      },
    });
    const adding = writer.addEntry('volumes/0.tar.zst', endless, {
      compression: 'store',
      signal: controller.signal,
    });
    controller.abort();
    await expect(adding).rejects.toThrow();
    await expect(writer.finish()).rejects.toThrow('failed');
    await writer.abort();
    expect(await readdir(directory)).toEqual([]);
  });

  it('fails the entry when its source fails', async () => {
    const writer = await BackupArchiveWriter.create(archivePath());
    const failing = Readable.from(
      (async function* () {
        yield Buffer.from('partial');
        throw new Error('helper exited with code 2');
      })(),
    );
    await expect(
      writer.addEntry('volumes/0.tar.zst', failing, { compression: 'store' }),
    ).rejects.toThrow('helper exited with code 2');
    await writer.abort();
    expect(await readdir(directory)).toEqual([]);
  });

  it('reports progress as entry data is written', async () => {
    const writer = await BackupArchiveWriter.create(archivePath());
    const progress: number[] = [];
    const MiB = 1024 * 1024;
    const data = Readable.from([
      Buffer.alloc(2 * MiB, 1),
      Buffer.alloc(MiB, 2),
    ]);
    await writer.addEntry('volumes/0.tar.zst', data, {
      compression: 'store',
      onProgress: (bytesWritten) => progress.push(bytesWritten),
    });
    await writer.abort();
    expect(progress.length).toBeGreaterThanOrEqual(2);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBeGreaterThan(3 * MiB);
  });

  it('writes an entry made of many small chunks intact', async () => {
    const parts = Array.from({ length: 5_000 }, (_, index) =>
      String(index % 10).repeat((index % 7) + 1),
    );
    const writer = await BackupArchiveWriter.create(archivePath());
    const entry = await writer.addEntry('volumes/0.tar.zst', chunks(...parts), {
      compression: 'store',
    });
    await writer.finish();

    const reader = await BackupArchiveReader.open(archivePath());
    try {
      const content = await readAll(
        await reader.openEntry('volumes/0.tar.zst'),
      );
      expect(content.toString()).toBe(parts.join(''));
      expect(entry.sizeBytes).toBe(content.length);
    } finally {
      reader.close();
    }
  });

  describe('verification against the manifest', () => {
    it('reads the manifest and accepts matching entries', async () => {
      const written = await writeBackup();
      const reader = await BackupArchiveReader.open(archivePath());
      try {
        const manifest = await reader.unlock();
        expect(manifest).toMatchObject(written);
        const verified: number[] = [];
        await reader.verify(manifest, {
          onProgress: (bytes) => verified.push(bytes),
        });
        expect(verified.at(-1)).toBe(5 + 'SQLite format 3'.length);
      } finally {
        reader.close();
      }
    });

    it('rejects an entry whose checksum differs', async () => {
      await writeBackup((manifest) => {
        manifest.entries[1].sha256 = '0'.repeat(64);
      });
      const reader = await BackupArchiveReader.open(archivePath());
      try {
        const error = await expectArchiveError(
          reader.verify(await reader.unlock()),
          'checksum_mismatch',
        );
        expect(error.details).toEqual({ entry: 'secrets.sealed' });
      } finally {
        reader.close();
      }
    });

    it('rejects a damaged entry', async () => {
      await writeBackup();
      const reader = await BackupArchiveReader.open(archivePath());
      const manifest = await reader.unlock();
      reader.close();
      const file = await open(archivePath(), 'r+');
      try {
        const contents = await file.readFile();
        const at = contents.indexOf('hello');
        await file.write(Buffer.from('j'), 0, 1, at);
      } finally {
        await file.close();
      }
      const damaged = await BackupArchiveReader.open(archivePath());
      try {
        await expectArchiveError(damaged.verify(manifest), 'checksum_mismatch');
      } finally {
        damaged.close();
      }
    });

    it.each([
      [
        'an entry the manifest lists but the archive lacks',
        (manifest: ReleasedManifest) => {
          manifest.entries.push({
            name: 'web/device-icons/a.png',
            sha256: '0'.repeat(64),
            sizeBytes: 1,
            compression: 'deflate',
          });
        },
      ],
      [
        'an entry the manifest does not list',
        (manifest: ReleasedManifest) => {
          manifest.entries.splice(0, 1);
        },
      ],
      [
        'an entry with a different size',
        (manifest: ReleasedManifest) => {
          manifest.entries[1].sizeBytes = 6;
        },
      ],
      [
        'an entry with a different compression',
        (manifest: ReleasedManifest) => {
          manifest.entries[1].compression = 'deflate';
        },
      ],
    ])('rejects %s', async (_label, edit) => {
      await writeBackup(edit);
      const reader = await BackupArchiveReader.open(archivePath());
      try {
        await expectArchiveError(
          reader.verify(await reader.unlock()),
          'archive_invalid',
        );
      } finally {
        reader.close();
      }
    });

    it('rejects an archive without a manifest', async () => {
      const writer = await BackupArchiveWriter.create(archivePath());
      await writer.addEntry('secrets.sealed', Buffer.from('hello'), {
        compression: 'store',
      });
      await writer.finish();
      const reader = await BackupArchiveReader.open(archivePath());
      try {
        await expectArchiveError(reader.unlock(), 'archive_invalid');
      } finally {
        reader.close();
      }
    });

    it('rejects a file that is not a zip archive', async () => {
      const file = await open(archivePath(), 'w');
      await file.writeFile('not a zip file');
      await file.close();
      await expectArchiveError(
        BackupArchiveReader.open(archivePath()),
        'archive_invalid',
      );
    });

    it('rejects a truncated archive', async () => {
      await writeBackup();
      const file = await open(archivePath(), 'r+');
      await file.truncate((await file.stat()).size - 10);
      await file.close();
      await expectArchiveError(
        BackupArchiveReader.open(archivePath()),
        'archive_invalid',
      );
    });
  });

  it('writes Zip64 entries larger than 4 GiB from a stream', async () => {
    const chunk = Buffer.alloc(1024 * 1024);
    const chunkCount = 4 * 1024 + 1; // 4 GiB + 1 MiB of zeros, never held in memory
    const size = chunk.length * chunkCount;
    const zerosSha256 =
      '829816e339ff597ec3ada4c30fc840d3f2298444169d242952a54bcf3fcd7747';
    const writer = await BackupArchiveWriter.create(archivePath());
    await expect(
      writer.addEntry(
        'volumes/0.tar.zst',
        Readable.from(
          (function* () {
            for (let index = 0; index < chunkCount; index += 1) yield chunk;
          })(),
        ),
        { compression: 'store' },
      ),
    ).resolves.toEqual({
      name: 'volumes/0.tar.zst',
      sha256: zerosSha256,
      sizeBytes: size,
      compression: 'store',
    });
    // Stored after the large entry, so its local header offset is past 4 GiB.
    await writer.addEntry('secrets.sealed', Buffer.from('hello'), {
      compression: 'store',
    });
    const manifest = manifestFor([...writer.entries]);
    await writer.addEntry('manifest.json', manifestJson(manifest), {
      compression: 'deflate',
    });
    await writer.finish();

    const reader = await BackupArchiveReader.open(archivePath());
    try {
      expect(
        reader.entries.map(({ name, sizeBytes }) => [name, sizeBytes]),
      ).toEqual([
        ['volumes/0.tar.zst', size],
        ['secrets.sealed', 5],
        ['manifest.json', expect.any(Number)],
      ]);
      await expect(reader.readEntry('secrets.sealed', 5)).resolves.toEqual(
        Buffer.from('hello'),
      );
      await reader.verify(await reader.unlock());
    } finally {
      reader.close();
    }
  }, 180_000);
});
