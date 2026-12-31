import { it, expect, vi } from 'vitest';
import { serveControllers } from '../../../feature-flags/testing/serve-controllers';
import { DockerOperationSettingsController } from './docker-operation-settings.controller';
import { DockerOperationSettingsService } from '../services/docker-operation-settings.service';

it('rejects invalid limits before applying them', async () => {
  const settings = {
    getLimits: vi.fn(),
    updateLimits: vi.fn((value) => value),
  };
  const app = await serveControllers({
    controllers: [DockerOperationSettingsController],
    providers: [
      { provide: DockerOperationSettingsService, useValue: settings },
    ],
  });
  try {
    const payload = {
      maxConcurrentReads: 8,
      maxConcurrentLongOperations: 4,
      slowRequestWarningMs: 5000,
      longOperationTimeoutMs: 1_800_000,
    };
    const valid = await app.inject({
      method: 'PUT',
      url: '/platform/docker/operation-limits',
      payload,
    });
    expect(valid.statusCode).toBe(200);
    const invalid = await app.inject({
      method: 'PUT',
      url: '/platform/docker/operation-limits',
      payload: { ...payload, maxConcurrentReads: 0 },
    });
    expect(invalid.statusCode).toBe(400);
    expect(settings.updateLimits).toHaveBeenCalledTimes(1);
  } finally {
    await app.close();
  }
});
