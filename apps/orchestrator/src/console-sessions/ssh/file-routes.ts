import { applyDecorators, Get, Post, StreamableFile } from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
} from '@nestjs/swagger';
import {
  machineFilesSchema,
  machineUploadSchema,
} from '@rebroid/core/contracts/machine-files';
import type { SshFiles } from './ssh-files';

// The routes to the files of an open terminal, the same below every kind of
// remote desktop. A controller adds only how its session is found.

export const ListFilesRoute = () =>
  applyDecorators(
    Get(),
    ApiOperation({
      summary:
        'A folder of the computer behind an open SSH session of the caller, below the home folder of the account that signed in. Folders come first. 409 `remote_session_not_open` for any other session, 422 `remote_files_unsupported` without SFTP, 404 `remote_file_not_found` and 403 `remote_file_refused` as the computer says, here and below.',
    }),
    ApiOkResponse({ standardSchema: machineFilesSchema }),
  );

export const DownloadFileRoute = () =>
  applyDecorators(
    Get('content'),
    ApiOperation({ summary: 'Downloads a file of the computer.' }),
    ApiProduces('application/octet-stream'),
    ApiOkResponse({ schema: { type: 'string', format: 'binary' } }),
  );

export const UploadFileRoute = () =>
  applyDecorators(
    Post(),
    ApiOperation({
      summary:
        'Writes a new file into a folder of the computer. A name that is taken gets a number. 413 `payload_too_large` over 256 MiB, and 429 `rate_limited` while four files are on their way.',
    }),
    ApiConsumes('multipart/form-data'),
    ApiBody({
      schema: {
        type: 'object',
        required: ['file'],
        properties: { file: { type: 'string', format: 'binary' } },
      },
    }),
    ApiCreatedResponse({ standardSchema: machineUploadSchema }),
  );

export const sendSshFile = async (
  files: SshFiles,
  path: string,
): Promise<StreamableFile> => {
  const { body, bytes } = await files.open(path);
  return new StreamableFile(body, {
    type: 'application/octet-stream',
    ...(bytes !== null && { length: bytes }),
  });
};
