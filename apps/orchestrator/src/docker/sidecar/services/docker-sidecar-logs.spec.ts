import { ConfigService } from '@nestjs/config';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import {
  configureFastifyPlatform,
  createFastifyAdapter,
} from '../../../platform/http-platform';
import { SharedSecretGuard } from '../../../security/shared-secret.guard';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { DockerSidecarController } from '../controllers/docker-sidecar.controller';
import { Readable } from 'node:stream';
import { DockerSidecarService } from './docker-sidecar.service';
import { DockerContainerLifecycleService } from '../../containers/services/docker-container-lifecycle.service';
import type { DockerEngineService } from '../../engine/services/docker-engine.service';
import type { DockerContainerExecService } from '../../containers/services/docker-container-exec.service';
import type { DockerSidecarApiService } from './docker-sidecar-api.service';
import type { DockerSidecarImageService } from './docker-sidecar-image.service';
import type { DockerSidecarNetworkService } from './docker-sidecar-network.service';

const setup = () => {
  const id = 'display-sidecar-id';
  const config = new ConfigService({
    app: {
      displaySidecar: {
        containerName: 'rebroid-display-sidecar',
        image: 'rebroid/display-sidecar:latest',
        buildContext: '../display-sidecar',
        autoStart: true,
        port: 8000,
        publishedHostPort: 0,
        webrtcUdpPort: 40000,
        webrtcIceHost: '',
      },
    },
  });
  const container = {
    id,
    inspect: () =>
      Promise.resolve({
        Id: id,
        State: {
          Running: true,
          Status: 'running',
          ExitCode: 0,
          OOMKilled: false,
        },
        RestartCount: 1,
      }),
  };
  const engine = {
    docker: { getContainer: () => container },
    read: <T>(operation: () => Promise<T>) => operation(),
  } as unknown as DockerEngineService;
  const getBoundedContainerLogs = jest.fn<
    Promise<string>,
    [string, number, number]
  >();
  getBoundedContainerLogs.mockImplementation(async (_id, tail) =>
    Array.from({ length: tail }, (_, index) => `line ${index + 1}\n`).join(''),
  );
  const lifecycle = {
    findContainerByName: async () => ({ Id: id }),
    inspectContainer: container.inspect,
    getBoundedContainerLogs,
  } as unknown as DockerContainerLifecycleService;
  const api = {
    probeHealth: async () => 'Connection was refused.',
  } as unknown as DockerSidecarApiService;
  const service = new DockerSidecarService(
    config,
    engine,
    lifecycle,
    {} as DockerContainerExecService,
    api,
    {} as DockerSidecarNetworkService,
    {} as DockerSidecarImageService,
  );
  return { getBoundedContainerLogs, service, id };
};

describe('display sidecar log boundaries', () => {
  it('validates the display-sidecar logs query before reading logs', async () => {
    const config = new ConfigService({ app: { sharedSecret: 'test-secret' } });
    const moduleRef = await Test.createTestingModule({
      controllers: [DockerSidecarController],
      providers: [
        { provide: ConfigService, useValue: config },
        {
          provide: DockerSidecarService,
          useValue: { getLogs: (expanded: boolean) => ({ expanded }) },
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    app.useGlobalGuards(new SharedSecretGuard(config));
    try {
      await configureFastifyPlatform(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
      const url = '/api/v1/platform/display-sidecar/logs';
      const headers = { 'x-orchestrator-secret': 'test-secret' };
      expect((await app.inject({ url })).statusCode).toBe(401);
      expect(
        (await app.inject({ url: `${url}?expanded=invalid`, headers }))
          .statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            url: `${url}?expanded=true&expanded=false`,
            headers,
          })
        ).statusCode,
      ).toBe(400);
      expect((await app.inject({ url, headers })).json()).toEqual({
        expanded: false,
      });
      expect(
        (await app.inject({ url: `${url}?expanded=true`, headers })).json(),
      ).toEqual({ expanded: true });
    } finally {
      await app.close();
    }
  });

  it('maps sidecar domain errors to the same HTTP statuses and codes', async () => {
    const config = new ConfigService({ app: { sharedSecret: 'test-secret' } });
    const moduleRef = await Test.createTestingModule({
      controllers: [DockerSidecarController],
      providers: [
        { provide: ConfigService, useValue: config },
        {
          provide: DockerSidecarService,
          useValue: {
            getLogs: () =>
              Promise.reject(
                new RequestRejectedError(
                  'not_found',
                  'Display sidecar container is not available.',
                ),
              ),
            listDisplaySessions: () =>
              Promise.reject(
                new RequestRejectedError(
                  'upstream_invalid',
                  'Display sidecar returned a malformed session list.',
                  'display_sidecar_invalid_response',
                ),
              ),
            releaseDisplaySession: () =>
              Promise.reject(
                new RequestRejectedError(
                  'conflict',
                  'Display sidecar returned a malformed session.',
                  'display_sidecar_invalid_response',
                ),
              ),
          },
        },
      ],
    }).compile();
    const app = moduleRef.createNestApplication<NestFastifyApplication>(
      createFastifyAdapter(),
    );
    app.useGlobalGuards(new SharedSecretGuard(config));
    try {
      await configureFastifyPlatform(app);
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
      const base = '/api/v1/platform/display-sidecar';
      const headers = { 'x-orchestrator-secret': 'test-secret' };
      const logs = await app.inject({ url: `${base}/logs`, headers });
      expect(logs.statusCode).toBe(404);
      expect(logs.json()).toEqual({
        statusCode: 404,
        code: 'not_found',
        message: 'Display sidecar container is not available.',
      });
      const sessions = await app.inject({ url: `${base}/sessions`, headers });
      expect(sessions.statusCode).toBe(502);
      expect(sessions.json()).toEqual({
        statusCode: 502,
        code: 'display_sidecar_invalid_response',
        message: 'Display sidecar returned a malformed session list.',
      });
      const release = await app.inject({
        method: 'DELETE',
        url: `${base}/sessions/session-1`,
        headers,
      });
      expect(release.statusCode).toBe(409);
      expect(release.json()).toMatchObject({
        code: 'display_sidecar_invalid_response',
      });
    } finally {
      await app.close();
    }
  });

  it('closes the Docker log stream once the byte budget is exceeded', async () => {
    const stream = Readable.from([
      Buffer.alloc(16),
      Buffer.alloc(16),
      Buffer.alloc(16),
    ]);
    const engine = {
      docker: {
        modem: {
          dial: (
            _options: unknown,
            callback: (error: null, body: Readable) => void,
          ) => callback(null, stream),
        },
      },
      read: <T>(operation: () => Promise<T>) => operation(),
    } as unknown as DockerEngineService;
    const lifecycle = new DockerContainerLifecycleService(engine);

    await expect(
      lifecycle.getBoundedContainerLogs('sidecar', 20, 20),
    ).rejects.toMatchObject({ rejection: 'too_large' });
    expect(stream.destroyed).toBe(true);
  });

  it('returns container state without reading logs during a failed health check', async () => {
    const { service, getBoundedContainerLogs } = setup();
    const health = await service.health();
    expect(health).toMatchObject({
      status: 'unhealthy',
      details: {
        containerStatus: 'running',
        exitCode: 0,
        oomKilled: false,
        restartCount: 1,
      },
    });
    expect(health.details).not.toHaveProperty('recentLogs');
    expect(getBoundedContainerLogs).not.toHaveBeenCalled();
  });

  it.each([
    [false, 20, 256 * 1024],
    [true, 200, 2 * 1024 * 1024],
  ])(
    'bounds Docker and the response for expanded=%s',
    async (expanded, lineLimit, readLimit) => {
      const { service, getBoundedContainerLogs, id } = setup();
      const logs = await service.getLogs(expanded);
      expect(getBoundedContainerLogs).toHaveBeenCalledWith(
        id,
        lineLimit + 1,
        readLimit,
      );
      expect(logs).toMatchObject({ lineLimit, truncated: true });
      expect(logs.output.split('\n')).toHaveLength(lineLimit);
      expect(logs.output).toMatch(/^line 2\n/);
    },
  );
});
