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
} from '@rebroid/libvirt-adapter/contracts';

export const statusOf: Readonly<Record<LibvirtErrorKind, number>> = {
  NotFound: 404,
  InvalidState: 409,
  Unsupported: 422,
  ConnectionLost: 503,
  Timeout: 503,
  HostUnavailable: 503,
  Denied: 502,
  Failed: 502,
};

export const codeOf: Readonly<Record<LibvirtErrorKind, string>> = {
  NotFound: 'not_found',
  InvalidState: 'invalid_state',
  Unsupported: 'unsupported',
  ConnectionLost: 'connection_lost',
  Timeout: 'timeout',
  HostUnavailable: 'host_unavailable',
  Denied: 'denied',
  Failed: 'failed',
};

/** Reasons precise enough to be the response's code instead of the kind's. */
const reasonCodes: ReadonlySet<string> = new Set([
  'machine_exists',
  'volume_exists',
  'machine_running',
  'media_locked',
  'host_busy',
  'agent_outdated',
  'disk_image_unsafe',
  'import_unreadable',
  'import_foreign',
  'import_refused',
]);

const responseCode = (error: LibvirtAdapterError) =>
  error.reason && reasonCodes.has(error.reason)
    ? error.reason
    : codeOf[error.kind];

/**
 * Whether the request may be sent again without asking anyone: it never
 * reached the host, or it only read. A change whose answer was lost may have run.
 */
const isRetryable = ({ kind, reason }: LibvirtAdapterError, method: string) =>
  kind === 'HostUnavailable' ||
  reason === 'host_busy' ||
  (method === 'GET' && (kind === 'ConnectionLost' || kind === 'Timeout'));

/** Maps the adapter's closed error set to the HTTP statuses of the spec. The message is already safe. */
@Injectable()
export class LibvirtErrorInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { method } = context.switchToHttp().getRequest<{ method: string }>();
    return next.handle().pipe(
      catchError((error: unknown) =>
        throwError(() =>
          error instanceof LibvirtAdapterError
            ? new HttpException(
                {
                  code: responseCode(error),
                  message: error.message,
                  ...(isRetryable(error, method) && { retryable: true }),
                },
                statusOf[error.kind],
              )
            : error,
        ),
      ),
    );
  }
}
