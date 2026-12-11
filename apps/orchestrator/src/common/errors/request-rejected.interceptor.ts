import {
  BadGatewayException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { catchError, type Observable, throwError } from 'rxjs';
import {
  RequestRejectedError,
  type RequestRejection,
} from './request-rejected.error';

const exceptions: Record<
  RequestRejection,
  new (body: string | object, options?: { cause?: unknown }) => HttpException
> = {
  not_found: NotFoundException,
  conflict: ConflictException,
  unavailable: ServiceUnavailableException,
  upstream_invalid: BadGatewayException,
};

const toHttpException = (error: RequestRejectedError) => {
  const Exception = exceptions[error.rejection];
  const options =
    error.cause === undefined ? undefined : { cause: error.cause };
  if (!error.code) return new Exception(error.message, options);
  return new Exception({ code: error.code, message: error.message }, options);
};

/** Maps `RequestRejectedError`s thrown below a controller to HTTP responses. */
@Injectable()
export class RequestRejectedInterceptor implements NestInterceptor {
  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next
      .handle()
      .pipe(
        catchError((error: unknown) =>
          throwError(() =>
            error instanceof RequestRejectedError
              ? toHttpException(error)
              : error,
          ),
        ),
      );
  }
}
