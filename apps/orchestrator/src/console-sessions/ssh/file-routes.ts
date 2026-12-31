import { StreamableFile } from '@nestjs/common';
import type { SshFiles } from './ssh-files';

// The routes to the files of an open terminal are the same below every kind of
// remote desktop. A controller adds only how its session is found.
//
// Each answers 409 `remote_session_not_open` unless the caller's own SSH session
// is open, 422 `remote_files_unsupported` without SFTP, and 404
// `remote_file_not_found` or 403 `remote_file_refused` as the computer says. An
// upload also answers 413 `payload_too_large` over 256 MiB, and 429
// `rate_limited` while four files are on their way.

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
