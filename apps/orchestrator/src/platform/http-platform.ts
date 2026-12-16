import { BadRequestException, ValidationPipe, type Type } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import fastifyHelmet from '@fastify/helmet';
import { LogController } from 'fastify';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { HttpErrorEnvelopeFilter } from './http-error-envelope.filter';
import { PinoNestLogger } from './pino-nest-logger';
import { secretHeaders } from '@rebroid/core/access/headers';
import { parseLogLevel, type LogLevel } from '@rebroid/core/logging/log-level';

type LogDestination = { write(message: string): void };

const redactedLogPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  ...secretHeaders.map((name) => `req.headers["${name}"]`),
  'res.headers["set-cookie"]',
];

class HttpValidationPipe extends ValidationPipe {
  override createExceptionFactory() {
    const defaultFactory = super.createExceptionFactory();
    return (errors: ValidationError[] = []) => {
      const exception = defaultFactory(errors) as BadRequestException;
      return new BadRequestException({
        ...(exception.getResponse() as object),
        fields: errors.map(({ property }) => property),
      });
    };
  }
}

const shouldDisableResponseCache = (url: string) => {
  const path = url.split('?')[0] ?? url;
  return (
    path === '/api/v1' ||
    path.startsWith('/api/v1/') ||
    path === '/health/live' ||
    path === '/health/ready'
  );
};

/** The level the orchestrator starts at; the server settings can change it at runtime. */
const startupLogLevel = () => parseLogLevel(process.env.REBROID_LOG_LEVEL);

/**
 * One line per completed request, at `debug`: `info` keeps to lifecycle events. Fastify's own
 * request logging writes two lines per request at `info`, so it is off. Every record names its
 * `service` in place of Pino's pid and hostname, as the other processes in the app container do.
 */
export const createFastifyAdapter = (
  stream?: LogDestination,
  level: LogLevel = startupLogLevel(),
) => {
  const adapter = new FastifyAdapter({
    genReqId: (request: IncomingMessage) => {
      const requestId = request.headers['x-request-id'];
      return typeof requestId === 'string' ? requestId : randomUUID();
    },
    logController: new LogController({ disableRequestLogging: true }),
    logger: {
      level,
      stream,
      base: { service: 'orchestrator' },
      serializers: {
        req: (request: { method: string; url: string }) => ({
          method: request.method,
          url: request.url.split('?')[0],
        }),
      },
      redact: {
        paths: redactedLogPaths,
        censor: '[redacted]',
      },
    },
  });
  adapter.getInstance().addHook('onResponse', (request, reply, done) => {
    request.log.debug(
      { req: request, res: reply, responseTime: reply.elapsedTime },
      'request completed',
    );
    done();
  });
  return adapter;
};

export const createOrchestratorApplication = (
  module: Type<unknown>,
  stream?: LogDestination,
  level?: LogLevel,
) => {
  const adapter = createFastifyAdapter(stream, level);
  return NestFactory.create<NestFastifyApplication>(module, adapter, {
    logger: new PinoNestLogger(adapter.getInstance().log),
  });
};

export const configureFastifyPlatform = async (app: NestFastifyApplication) => {
  const config = app.get(ConfigService);
  const fastify = app.getHttpAdapter().getInstance();

  await app.register(fastifyHelmet);
  fastify.addContentTypeParser(
    /^multipart\/form-data(?:;.*)?$/i,
    (_request, payload, done) => {
      done(null, payload);
    },
  );
  fastify.addHook('onRequest', (request, reply, done) => {
    reply.header('x-request-id', request.id);
    if (shouldDisableResponseCache(request.url)) {
      reply.header('cache-control', 'no-store');
    }
    done();
  });

  app.setGlobalPrefix('api/v1', {
    exclude: ['health/live', 'health/ready'],
  });

  const corsOrigins = config.get<string[]>('app.corsOrigins') ?? [];
  if (corsOrigins.length > 0) {
    app.enableCors({
      origin: corsOrigins,
      credentials: true,
    });
  }

  app.useGlobalFilters(new HttpErrorEnvelopeFilter());
  app.useGlobalPipes(
    new HttpValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );
};
