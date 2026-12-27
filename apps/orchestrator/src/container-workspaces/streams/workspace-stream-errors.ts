import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import {
  isRelayDown,
  StreamRelayError,
} from '../../stream-relay/contracts/stream-relay.port';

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

export const workspaceDownloadsOff = () =>
  new ForbiddenException(
    errorBody('forbidden', 'The container gives no files.'),
  );

export const workspaceFolderClosed = () =>
  new ForbiddenException(
    errorBody('forbidden', 'Only the Downloads folder can be opened.'),
  );

/** What a failure of the relay is for the browser. `message` is for one that lies with the container. */
export const relayFailure = (error: unknown, message: string) => {
  if (!(error instanceof StreamRelayError)) return error;
  if (error.code === 'not_found')
    return new NotFoundException(
      errorBody('not_found', 'The container does not have it.'),
      { cause: error },
    );
  if (error.code === 'busy')
    return new ServiceUnavailableException(
      errorBody('unavailable', 'The stream relay is busy.', {
        retryable: true,
      }),
      { cause: error },
    );
  if (isRelayDown(error)) return workspaceRelayUnavailable();
  return new BadGatewayException(errorBody('upstream_error', message), {
    cause: error,
  });
};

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
