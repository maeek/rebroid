import { describe, it, expect, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { DockerHelperImageService } from './docker-helper-image.service';

function fixture({
  configured,
  self,
}: {
  configured?: string;
  self: () => Promise<{ Image?: string }>;
}) {
  const config = new ConfigService({
    app: {
      docker: {
        socketPath: '/var/run/docker.sock',
        requestTimeoutMs: 15_000,
        slowRequestWarningMs: 5_000,
        maxConcurrentReads: 4,
        longOperationTimeoutMs: 30_000,
        maxConcurrentLongOperations: 4,
        resourcePrefix: 'rebroid',
      },
      backups: { helperImage: configured ?? '' },
    },
  });
  const engine = new DockerEngineService(config);
  const inspect = vi.fn(self);
  const getContainer = vi
    .spyOn(engine.docker, 'getContainer')
    .mockReturnValue({ inspect } as never);
  return {
    images: new DockerHelperImageService(engine, config),
    engine,
    inspect,
    getContainer,
  };
}

describe('DockerHelperImageService', () => {
  it('uses BACKUP_HELPER_IMAGE without inspecting the orchestrator', async () => {
    const { images, inspect } = fixture({
      configured: 'rebroid/app:1.2.3',
      self: () => Promise.resolve({ Image: 'sha256:self' }),
    });

    await expect(images.resolve()).resolves.toBe('rebroid/app:1.2.3');
    expect(inspect).not.toHaveBeenCalled();
  });

  it('retries the lookup after a Docker failure', async () => {
    const { images, inspect } = fixture({
      self: () => Promise.reject(new Error('Docker unavailable')),
    });

    await expect(images.resolve()).rejects.toThrow('Docker unavailable');
    inspect.mockResolvedValueOnce({ Image: 'sha256:self' });
    await expect(images.resolve()).resolves.toBe('sha256:self');
  });
});
