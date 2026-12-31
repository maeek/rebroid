import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Controller, Post } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { runtimeQuotaHeaders } from '@rebroid/core/machines/runtime-quota';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import { OpenMachineQuota } from './open-machine-quota.decorator';

@Controller()
class StartController {
  @Post('start')
  start(@OpenMachineQuota() limit?: number) {
    return { limit: limit ?? null };
  }
}

describe('open-machine limit header', () => {
  let server: NestFastifyApplication;

  beforeAll(async () => {
    server = await serveControllers({
      controllers: [StartController],
      logger: false,
    });
  });

  afterAll(() => server.close());

  const start = (headers: Record<string, string>) =>
    server.inject({ method: 'POST', url: '/start', headers });

  it.each(['', '-1', '1.5', 'lots'])(
    'answers 400 for the invalid value "%s"',
    async (value) => {
      const response = await start({
        [runtimeQuotaHeaders.maxOpenApps]: value,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({
        message: 'Invalid open machine limit.',
      });
    },
  );
});
