import {
  ConflictException,
  ForbiddenException,
  HttpException,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';

export const workspaceNotRunning = () =>
  new ConflictException(
    errorBody('workspace_not_running', 'The container is not running.'),
  );

export const workspaceRelayUnavailable = () =>
  new ConflictException(
    errorBody(
      'workspace_relay_unavailable',
      'The stream relay is not available.',
    ),
  );

/** The same answer whatever is wrong with the ticket, so that tickets cannot be probed. */
export const streamTicketRefused = () =>
  new UnauthorizedException(
    errorBody('unauthenticated', 'The stream is not open.'),
  );

export const streamControlRequired = () =>
  new ForbiddenException(
    errorBody('forbidden', 'The stream may not change the container.'),
  );

export const streamUploadsOff = () =>
  new ForbiddenException(
    errorBody('forbidden', 'The container takes no files.'),
  );

export const uploadTooLarge = () =>
  new PayloadTooLargeException(
    errorBody('payload_too_large', 'The file is too large.'),
  );

export const tooManyUploads = () =>
  new HttpException(
    errorBody('rate_limited', 'Too many files are being uploaded.', {
      retryable: true,
    }),
    429,
  );
