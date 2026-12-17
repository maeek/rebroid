import {
  type CallHandler,
  type ExecutionContext,
  HttpException,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, type Observable, throwError } from 'rxjs';
import {
  LibvirtAdapterError,
  type LibvirtErrorKind,
} from '../../libvirt/contracts/libvirt-error';

const statusOf: Readonly<Record<LibvirtErrorKind, number>> = {
  NotFound: 404,
  InvalidState: 409,
  Unsupported: 422,
  ConnectionLost: 503,
  Timeout: 503,
  HostUnavailable: 503,
  Denied: 502,
  Failed: 502,
};

const codeOf: Readonly<Record<LibvirtErrorKind, string>> = {
  NotFound: 'not_found',
  InvalidState: 'invalid_state',
  Unsupported: 'unsupported',
  ConnectionLost: 'connection_lost',
  Timeout: 'timeout',
  HostUnavailable: 'host_unavailable',
  Denied: 'denied',
  Failed: 'failed',
};

/** Failures that may pass: repeating the request is safe once the host answers again. */
const retryable: ReadonlySet<LibvirtErrorKind> = new Set([
  'ConnectionLost',
  'Timeout',
  'HostUnavailable',
]);

/** Maps the adapter's closed error set to the HTTP statuses of the spec. The message is already safe. */
@Injectable()
export class LibvirtErrorInterceptor implements NestInterceptor {
  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next
      .handle()
      .pipe(
        catchError((error: unknown) =>
          throwError(() =>
            error instanceof LibvirtAdapterError
              ? new HttpException(
                  {
                    code: codeOf[error.kind],
                    message: error.message,
                    ...(retryable.has(error.kind) && { retryable: true }),
                  },
                  statusOf[error.kind],
                )
              : error,
          ),
        ),
      );
  }
}
