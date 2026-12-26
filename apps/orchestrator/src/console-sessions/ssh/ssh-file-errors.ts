import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values';
import { errorBody } from '../../common/errors/error-body';

/** Also for a session of somebody else, or of another computer. */
export const remoteSessionNotOpen = () =>
  new ConflictException(
    errorBody('remote_session_not_open', 'The connection is not open.'),
  );

export const filesUnsupported = (cause: unknown) =>
  new UnprocessableEntityException(
    errorBody(
      'remote_files_unsupported',
      'The SSH server does not offer files over SFTP.',
    ),
    { cause },
  );

export const tooManyTransfers = () =>
  new HttpException(
    errorBody('rate_limited', 'Too many files are being transferred.', {
      retryable: true,
    }),
    429,
  );

export const fileTooLarge = () =>
  new PayloadTooLargeException(
    errorBody(
      'payload_too_large',
      `A file can have ${machineFileLimits.upload / 1024 ** 2} MiB.`,
    ),
  );

export const fileNotFound = () =>
  new NotFoundException(
    errorBody('remote_file_not_found', 'The computer does not have the file.'),
  );

/** What SFTP's own codes mean. Only these two say more than that it failed. */
const noSuchFile = 2;
const permissionDenied = 3;

/** What a refused request is for the browser. The computer's own words stay in the cause. */
export const fileFailure = (error: unknown): Error => {
  if (error instanceof HttpException) return error;
  const { code } = error as { code?: unknown };
  if (code === noSuchFile) return fileNotFound();
  if (code === permissionDenied)
    return new ForbiddenException(
      errorBody('remote_file_refused', 'The computer did not allow it.'),
    );
  return new BadGatewayException(
    errorBody('upstream_error', 'The computer did not answer as expected.'),
    { cause: error },
  );
};
