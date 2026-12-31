import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, readdir, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import { BackupArchiveReader } from '../archive/backup-archive-reader';
import {
  TEST_PASSPHRASE,
  writeTestBackup,
} from '../restore/testing/test-backup-archive';
import { BackupDefinitionsService } from './backup-definitions.service';
import { BackupFilesService } from './backup-files.service';

const machine = 'virtual-machines/lab-1/machines/web-1.xml';
const fileName = 'rebroid-backup-20261230T100000Z.zip';
const definitions = { [machine]: '<domain/>' };

describe('BackupDefinitionsService', () => {
  let directory: string;
  let service: BackupDefinitionsService;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'rebroid-definitions-spec-'));
    service = new BackupDefinitionsService(
      new BackupFilesService({
        get: () => directory,
        getOrThrow: () => directory,
      } as never),
    );
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  const contentOf = async (zip: Buffer) => {
    const path = join(directory, 'answer.zip');
    await writeFile(path, zip);
    const reader = await BackupArchiveReader.open(path);
    try {
      return Object.fromEntries(
        await Promise.all(
          reader.entries.map(
            async ({ name }) =>
              [
                name,
                (await buffer(await reader.openEntry(name))).toString(),
              ] as const,
          ),
        ),
      );
    } finally {
      reader.close();
    }
  };

  const refusal = (code: string, message?: string) => ({
    response: { code, ...(message && { message }) },
  });

  it.each([
    ['readable', null, undefined],
    ['encrypted', TEST_PASSPHRASE, TEST_PASSPHRASE],
  ])(
    'packs the definitions of a backup that is %s',
    async (_kind, written, given) => {
      await writeTestBackup(join(directory, fileName), {
        definitions,
        passphrase: written,
      });

      const zip = await service.archive(fileName, given);

      expect(await contentOf(zip)).toEqual(definitions);
    },
  );

  it.each([undefined, '', 'something else'])(
    'opens no encrypted backup with the passphrase %p',
    async (passphrase) => {
      await writeTestBackup(join(directory, fileName), { definitions });

      await expect(service.archive(fileName, passphrase)).rejects.toMatchObject(
        refusal('backup_passphrase_wrong'),
      );
    },
  );

  it.each([
    ['holds none', {}],
    ['is of a release that knew none', { released: true }],
  ])('has nothing to give when the backup %s', async (_case, request) => {
    await writeTestBackup(join(directory, fileName), request);

    await expect(
      service.archive(fileName, TEST_PASSPHRASE),
    ).rejects.toMatchObject(
      refusal('not_found', 'This backup holds no definitions.'),
    );
  });

  it('says that a damaged backup cannot be read', async () => {
    const path = join(directory, fileName);
    await writeTestBackup(path, { definitions });
    await truncate(path, 2000);

    await expect(
      service.archive(fileName, TEST_PASSPHRASE),
    ).rejects.toMatchObject(refusal('backup_file_invalid'));
    expect(await readdir(directory)).toEqual([fileName]);
  });
});
