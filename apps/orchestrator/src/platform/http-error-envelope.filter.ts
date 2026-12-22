import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { getErrorMessage } from '../common/error-message';
import { isEngineUnavailable } from '../common/errors/engine-unavailable';
import { statusErrorCode } from '../common/errors/error-codes';
import {
  RequestRejectedError,
  requestRejectionToHttpException,
} from '../common/errors/request-rejected.error';

type ErrorEnvelope = {
  statusCode: number;
  code: string;
  message: string;
  [key: string]: unknown;
};

const internalMessage = 'The orchestrator could not complete the request.';

const messageFrom = (value: unknown, fallback: string) => {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (Array.isArray(value)) {
    const parts = value.filter(
      (part): part is string => typeof part === 'string' && !!part.trim(),
    );
    if (parts.length) return parts.join('; ');
  }
  return fallback;
};

/**
 * Normalizes an HttpException response into the shared envelope: every error
 * carries a status, a code and one message string. Extra keys such as
 * `fields` or `feature` pass through unchanged.
 */
const toErrorEnvelope = (
  status: number,
  response: string | object,
): ErrorEnvelope => {
  const fallbackMessage =
    status >= 500 ? internalMessage : 'The request could not be completed.';
  if (typeof response === 'string') {
    return {
      statusCode: status,
      code: statusErrorCode(status),
      message: messageFrom(response, fallbackMessage),
    };
  }
  const body = { ...(response as Record<string, unknown>) };
  const { code, message } = body;
  delete body.statusCode;
  delete body.error;
  delete body.code;
  delete body.message;
  const rest = body;
  return {
    ...rest,
    statusCode: status,
    code:
      typeof code === 'string' && code.trim() ? code : statusErrorCode(status),
    message: messageFrom(message, fallbackMessage),
  };
};

@Catch()
export class HttpErrorEnvelopeFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorEnvelopeFilter.name);

  catch(caught: unknown, host: ArgumentsHost) {
    if (host.getType() !== 'http') throw caught;
    const exception =
      caught instanceof RequestRejectedError
        ? requestRejectionToHttpException(caught)
        : caught;
    const reply = host.switchToHttp().getResponse<FastifyReply>();

    let envelope: ErrorEnvelope;
    if (exception instanceof HttpException) {
      envelope = toErrorEnvelope(
        exception.getStatus(),
        exception.getResponse(),
      );
      if (envelope.statusCode >= 500) {
        this.logger.warn(
          `${envelope.code}: ${envelope.message}`,
          exception.stack,
        );
      }
    } else if (isEngineUnavailable(exception)) {
      this.logger.warn(
        `container_engine_unavailable: ${getErrorMessage(exception)}`,
      );
      envelope = {
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        code: 'container_engine_unavailable',
        message: 'The container engine is unavailable.',
      };
    } else {
      this.logger.error(
        exception instanceof Error ? exception.message : 'Unhandled error',
        exception instanceof Error ? exception.stack : undefined,
      );
      envelope = {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        code: 'internal',
        message: internalMessage,
      };
    }

    if (reply.sent) return;
    void reply.status(envelope.statusCode).send(envelope);
  }
}
