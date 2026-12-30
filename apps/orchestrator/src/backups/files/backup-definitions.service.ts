import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { errorBody } from '../../common/errors/error-body';
import { BackupArchiveError } from '../archive/backup-archive-error';
import { BackupArchiveReader } from '../archive/backup-archive-reader';
import { BackupArchiveWriter } from '../archive/backup-archive-writer';
import { DEFINITIONS_FOLDER } from '../archive/manifest';
import {
  PassphraseRequiredError,
  WrongPassphraseError,
} from '../archive/passphrase-key';
import { BackupFilesService } from './backup-files.service';

/** Far above what hosts have, so that a crafted backup does not fill the memory. */
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;

/**
 * Hands out the definitions of machines that a backup holds, as a zip for a
 * person. Rebroid itself never applies them.
 */
@Injectable()
export class BackupDefinitionsService {
  constructor(private readonly files: BackupFilesService) {}

  async archive(fileName: string, passphrase?: string): Promise<Buffer> {
    const { path } = await this.files.resolve(fileName);
    try {
      return await this.pack(path, passphrase);
    } catch (error) {
      if (
        error instanceof PassphraseRequiredError ||
        error instanceof WrongPassphraseError
      )
        throw new UnprocessableEntityException(
          errorBody('backup_passphrase_wrong', error.message),
        );
      if (error instanceof BackupArchiveError)
        throw new UnprocessableEntityException(
          errorBody('backup_file_invalid', error.message),
        );
      throw error;
    }
  }

  private async pack(path: string, passphrase: string | undefined) {
    const reader = await BackupArchiveReader.open(path);
    const directory = await mkdtemp(join(tmpdir(), 'rebroid-definitions-'));
    try {
      const manifest = await reader.unlock({ passphrase });
      const { files } = manifest.definitions;
      if (!files.length)
        throw new NotFoundException(
          errorBody('not_found', 'This backup holds no definitions.'),
        );
      if (
        files.reduce((sum, { sizeBytes }) => sum + sizeBytes, 0) >
        MAX_TOTAL_BYTES
      )
        throw new BackupArchiveError(
          'archive_invalid',
          'The definitions in the backup are too large.',
        );
      const archivePath = join(directory, 'definitions.zip');
      const writer = await BackupArchiveWriter.create(archivePath);
      try {
        for (const { entry, sizeBytes } of files)
          await writer.addEntry(
            entry.slice(DEFINITIONS_FOLDER.length),
            await reader.readVerifiedEntry(manifest, entry, sizeBytes),
            { compression: 'deflate' },
          );
        await writer.finish();
      } catch (error) {
        await writer.abort();
        throw error;
      }
      return await readFile(archivePath);
    } finally {
      reader.close();
      await rm(directory, { recursive: true, force: true });
    }
  }
}
