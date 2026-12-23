import {
  Body,
  ConflictException,
  Controller,
  Get,
  Logger,
  Module,
  NotFoundException,
  Post,
  Req,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import type { FastifyRequest } from 'fastify';
import {
  createAndroidDeviceSchema,
  type CreateAndroidDevice,
} from '@rebroid/core/contracts/android-devices';
import { markEngineUnavailable } from '../common/errors/engine-unavailable';
import { errorBody } from '../common/errors/error-body';
import { RequestRejectedError } from '../common/errors/request-rejected.error';
import { MetricsController } from '../metrics/metrics.controller';
import { MetricsService } from '../metrics/metrics.service';
import { SecurityModule } from '../security/security.module';
import {
  configureFastifyPlatform,
  createFastifyAdapter,
  createOrchestratorApplication,
} from './http-platform';

@Controller()
class SmokeController {
  private readonly logger = new Logger(SmokeController.name);

  @Get('echo')
  echo() {
    return { ok: true };
  }

  @Get('log')
  log() {
    this.logger.log({ event: 'smoke', details: { ready: true } });
    this.logger.debug('debug details');
    this.logger.error(
      'operation failed',
      'Error: operation failed\n    at test.ts:1:1',
    );
    return { ok: true };
  }

  @Get('busy')
  busy() {
    throw new ConflictException(
      errorBody(
        'application_busy',
        'Wait for the current start to finish, then try again.',
        { retryable: true },
      ),
    );
  }

  @Get('missing')
  missing() {
    throw new NotFoundException('Application not found.');
  }

  @Get('rejected')
  rejected() {
    throw new RequestRejectedError(
      'conflict',
      'Docker image "x" is not available locally.',
    );
  }

  @Get('rejected-coded')
  rejectedCoded() {
    throw new RequestRejectedError(
      'too_large',
      'The container log tail exceeds the read limit.',
      'application_busy',
    );
  }

  @Get('explode')
  explode() {
    throw new Error('database file /var/lib/rebroid/state.db is locked');
  }

  @Get('engine-gone')
  engineGone() {
    const error = new Error('connect ENOENT /run/user/1000/docker.sock');
    markEngineUnavailable(error);
    throw error;
  }

  @Get('health/live')
  live() {
    return { ok: true };
  }

  @Post('upload')
  upload(@Req() request: FastifyRequest) {
    return {
      contentType: request.headers['content-type'],
      bodyIsStream:
        typeof (request.body as { pipe?: unknown } | undefined)?.pipe ===
        'function',
    };
  }

  @Post('validate-app')
  validateApp(
    @Body({ schema: createAndroidDeviceSchema }) dto: CreateAndroidDevice,
  ) {
    return dto;
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [
        () => ({
          app: {
            corsOrigins: [],
            sharedSecret: 'test-secret',
          },
        }),
      ],
    }),
    SecurityModule,
  ],
  controllers: [SmokeController, MetricsController],
  providers: [
    {
      provide: MetricsService,
      useValue: {
        registry: {
          contentType: 'text/plain; version=0.0.4',
          metrics: async () => 'rebroid_metric 1\n',
        },
        dockerSnapshot: () => ({
          collectedAt: new Date().toISOString(),
          containers: [],
        }),
      },
    },
  ],
})
class SmokeModule {}

it('writes Nest startup, service and HTTP logs as single-line Pino records', async () => {
  const output: string[] = [];
  const app = await createOrchestratorApplication(
    SmokeModule,
    {
      write: (chunk) => {
        output.push(chunk);
      },
    },
    'debug',
  );
  try {
    await configureFastifyPlatform(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    await app.inject({
      method: 'GET',
      url: '/api/v1/log?secret=hidden',
      headers: {
        'x-orchestrator-secret': 'test-secret',
        'x-request-id': 'request-1',
      },
    });
    const records = output
      .join('')
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line) as unknown);
    expect(records).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 30, context: 'NestFactory' }),
        expect.objectContaining({
          level: 30,
          context: 'SmokeController',
          event: 'smoke',
          details: { ready: true },
        }),
        expect.objectContaining({
          level: 20,
          context: 'SmokeController',
          msg: 'debug details',
        }),
        expect.objectContaining({
          level: 50,
          context: 'SmokeController',
          msg: 'operation failed',
          stack: 'Error: operation failed\n    at test.ts:1:1',
        }),
        expect.objectContaining({
          level: 20,
          reqId: 'request-1',
          req: { method: 'GET', url: '/api/v1/log' },
          msg: 'request completed',
        }),
      ]),
    );
    expect(output.join('')).not.toMatch(/secret=hidden|test-secret/);
    for (const record of records) {
      expect(record).toMatchObject({ service: 'orchestrator' });
      expect(record).not.toHaveProperty('hostname');
    }
  } finally {
    await app.close();
    Logger.overrideLogger(new Logger());
  }
});

it('keeps requests and debug messages out of the info level', async () => {
  const output: string[] = [];
  const app = await createOrchestratorApplication(
    SmokeModule,
    {
      write: (chunk) => {
        output.push(chunk);
      },
    },
    'info',
  );
  try {
    await configureFastifyPlatform(app);
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    await app.inject({
      method: 'GET',
      url: '/api/v1/log',
      headers: { 'x-orchestrator-secret': 'test-secret' },
    });
    const records = output
      .join('')
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line) as { level: number; msg?: string });
    expect(records.some(({ level }) => level < 30)).toBe(false);
    expect(records.some(({ msg }) => msg === 'request completed')).toBe(false);

    app.getHttpAdapter().getInstance().log.level = 'debug';
    await app.inject({
      method: 'GET',
      url: '/api/v1/log',
      headers: { 'x-orchestrator-secret': 'test-secret' },
    });
    expect(output.join('')).toContain('"msg":"request completed"');
  } finally {
    await app.close();
    Logger.overrideLogger(new Logger());
  }
});

describe('Fastify HTTP platform', () => {
  let app: NestFastifyApplication;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [SmokeModule],
    }).compile();

    app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    await configureFastifyPlatform(app);
    SwaggerModule.setup(
      'docs',
      app,
      SwaggerModule.createDocument(app, new DocumentBuilder().build()),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('serves development documentation and static assets without optional dependency failures', async () => {
    for (const url of ['/docs', '/docs/swagger-ui-bundle.js', '/docs-json']) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(200);
    }
  });

  it('uses the shared-secret guard globally and keeps liveness public', async () => {
    await app
      .inject({ method: 'GET', url: '/api/v1/echo' })
      .then((response) => {
        expect(response.statusCode).toBe(401);
      });

    await app
      .inject({ method: 'GET', url: '/health/live' })
      .then((response) => {
        expect(response.statusCode).toBe(200);
      });
  });

  it('sets request id and no-store headers on API responses', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/echo',
      headers: {
        'x-request-id': 'request-1',
        'x-orchestrator-secret': 'test-secret',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['x-request-id']).toBe('request-1');
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('identifies invalid create-app fields while retaining the validation messages', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/validate-app',
      headers: { 'x-orchestrator-secret': 'test-secret' },
      payload: { name: 'A', memoryLimitMb: 32 },
    });

    expect(response.statusCode).toBe(400);
    const body = response.json();
    expect(body).toMatchObject({
      statusCode: 400,
      code: 'validation',
      fields: ['name', 'memoryLimitMb'],
    });
    expect(body.message).toEqual(expect.stringContaining('name'));
    expect(body.message).toEqual(expect.stringContaining('memoryLimitMb'));
    expect(body).not.toHaveProperty('error');
  });

  it('keeps registered codes and adds status codes to every error', async () => {
    const headers = { 'x-orchestrator-secret': 'test-secret' };
    const coded = await app.inject({
      method: 'GET',
      url: '/api/v1/busy',
      headers,
    });
    expect(coded.statusCode).toBe(409);
    expect(coded.json()).toEqual({
      statusCode: 409,
      code: 'application_busy',
      message: 'Wait for the current start to finish, then try again.',
      retryable: true,
    });

    const plain = await app.inject({
      method: 'GET',
      url: '/api/v1/missing',
      headers,
    });
    expect(plain.json()).toEqual({
      statusCode: 404,
      code: 'not_found',
      message: 'Application not found.',
    });

    const unauthenticated = await app.inject({
      method: 'GET',
      url: '/api/v1/echo',
    });
    expect(unauthenticated.json()).toMatchObject({
      statusCode: 401,
      code: 'unauthenticated',
    });
  });

  it('answers domain rejections from any controller like the matching HTTP error', async () => {
    const headers = { 'x-orchestrator-secret': 'test-secret' };
    const plain = await app.inject({
      method: 'GET',
      url: '/api/v1/rejected',
      headers,
    });
    expect(plain.statusCode).toBe(409);
    expect(plain.json()).toEqual({
      statusCode: 409,
      code: 'conflict',
      message: 'Docker image "x" is not available locally.',
    });

    const coded = await app.inject({
      method: 'GET',
      url: '/api/v1/rejected-coded',
      headers,
    });
    expect(coded.statusCode).toBe(413);
    expect(coded.json()).toEqual({
      statusCode: 413,
      code: 'application_busy',
      message: 'The container log tail exceeds the read limit.',
    });
  });

  it('hides unexpected failures behind an internal error', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/explode',
      headers: { 'x-orchestrator-secret': 'test-secret' },
    });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({
      statusCode: 500,
      code: 'internal',
      message: 'The orchestrator could not complete the request.',
    });
  });

  it('answers 503 for an engine that cannot be reached, without its socket path', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/engine-gone',
      headers: { 'x-orchestrator-secret': 'test-secret' },
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      statusCode: 503,
      code: 'container_engine_unavailable',
      message: 'The container engine is unavailable.',
    });
  });

  it('returns Prometheus metrics with the registry content type', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/metrics',
      headers: {
        'x-orchestrator-secret': 'test-secret',
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.body).toBe('rebroid_metric 1\n');
  });

  it('accepts multipart streams without Express middleware', async () => {
    const boundary = 'rebroid-test-boundary';
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/upload',
      headers: {
        'content-type': `multipart/form-data; boundary=${boundary}`,
        'x-orchestrator-secret': 'test-secret',
      },
      payload: [
        `--${boundary}`,
        'Content-Disposition: form-data; name="file"; filename="test.txt"',
        'Content-Type: text/plain',
        '',
        'hello',
        `--${boundary}--`,
        '',
      ].join('\r\n'),
    });

    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({
      contentType: `multipart/form-data; boundary=${boundary}`,
      bodyIsStream: true,
    });
  });
});
