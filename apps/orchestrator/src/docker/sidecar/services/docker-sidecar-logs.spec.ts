import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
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
  const getBoundedContainerLogs = vi.fn();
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
    {} as never,
  );
  return { getBoundedContainerLogs, service };
};

describe('display sidecar log boundaries', () => {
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
});
