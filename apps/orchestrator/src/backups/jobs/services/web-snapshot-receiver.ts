import { BadRequestException } from '@nestjs/common';
import Busboy from 'busboy';
import { createWriteStream } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { MultipartUploadRequest } from '../../../common/http-upload';
import { errorBody } from '../../../common/errors/error-body';
import { isSafeBackupEntryName } from '../../archive/manifest';

export interface WebSnapshot {
  databasePath: string;
  icons: Array<{ name: string; path: string }>;
  mfaKey: string | null;
  schemaVersion: number;
}

const iconName = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const MAX_ICONS = 100_000;

const invalid = (message: string) =>
  new BadRequestException(errorBody('validation', message));

/**
 * Stages web's contribution to a backup job from a multipart request: the
 * database snapshot (file `database`), device icons (files `icons`, named by
 * their filename) and the text fields `mfaKey` and `webSchemaVersion`.
 */
export async function receiveWebSnapshot(
  request: MultipartUploadRequest,
  directory: string,
  signal?: AbortSignal,
): Promise<WebSnapshot> {
  const iconsDirectory = join(directory, 'device-icons');
  await mkdir(iconsDirectory, { recursive: true, mode: 0o700 });
  const contentType = request.headers['content-type'];
  if (
    !String(contentType ?? '')
      .toLowerCase()
      .startsWith('multipart/form-data')
  )
    throw invalid('A multipart web snapshot is required.');

  let parser: Busboy.Busboy;
  try {
    parser = Busboy({
      headers: request.headers,
      limits: { fields: 4, fieldSize: 4096, files: MAX_ICONS + 1 },
    });
  } catch {
    throw invalid('Invalid multipart content type.');
  }
  const databasePath = join(directory, 'web.sqlite');
  const writes: Promise<void>[] = [];
  const icons: WebSnapshot['icons'] = [];
  const fields: Record<string, string> = {};
  let database = false;

  const store = (stream: Readable, path: string) => {
    const write = pipeline(
      stream,
      createWriteStream(path, { flags: 'wx', mode: 0o600 }),
      { signal },
    );
    writes.push(write);
    write.catch(() => undefined);
  };

  await new Promise<void>((resolve, reject) => {
    let failed = false;
    const fail = (error: Error) => {
      if (failed) return;
      failed = true;
      request.unpipe(parser);
      parser.destroy();
      request.resume();
      reject(error);
    };
    parser.on('file', (name, stream, info) => {
      // A failed request destroys the parser, which ends open files with an error.
      stream.on('error', () => undefined);
      if (name === 'database' && !database) {
        database = true;
        store(stream, databasePath);
        return;
      }
      if (name === 'icons') {
        const fileName = info.filename ?? '';
        if (
          !iconName.test(fileName) ||
          !isSafeBackupEntryName(`web/device-icons/${fileName}`) ||
          icons.some((icon) => icon.name === fileName)
        ) {
          stream.resume();
          fail(
            invalid(
              `The device icon name ${JSON.stringify(fileName)} is not allowed.`,
            ),
          );
          return;
        }
        const path = join(iconsDirectory, fileName);
        icons.push({ name: fileName, path });
        store(stream, path);
        return;
      }
      stream.resume();
    });
    parser.on('field', (name, value) => {
      fields[name] = value;
    });
    parser.on('error', (error) => fail(error as Error));
    parser.on('filesLimit', () =>
      fail(invalid('The web snapshot has too many files.')),
    );
    parser.on('close', () => resolve());
    request.on('error', fail);
    signal?.addEventListener('abort', () => fail(signal.reason as Error), {
      once: true,
    });
    request.pipe(parser);
  });
  await Promise.all(writes);

  if (!database) throw invalid('The web snapshot has no database file.');
  const schemaVersion = Number(fields.webSchemaVersion);
  if (!Number.isSafeInteger(schemaVersion) || schemaVersion < 1)
    throw invalid('The web snapshot has no valid schema version.');
  const mfaKey = fields.mfaKey?.trim() || null;
  return { databasePath, icons, mfaKey, schemaVersion };
}
