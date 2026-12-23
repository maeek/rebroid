import { Controller, Post } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { runtimeQuotaHeaders } from '@rebroid/core/machines/runtime-quota';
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
    const module = await Test.createTestingModule({
      controllers: [StartController],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
      { logger: false },
    );
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterAll(() => server.close());

  const start = (headers: Record<string, string>) =>
    server.inject({ method: 'POST', url: '/start', headers });

  it('passes no limit when the header is absent', async () => {
    const response = await start({});
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ limit: null });
  });

  it.each(['0', '3'])('passes the whole number %s', async (value) => {
    const response = await start({ [runtimeQuotaHeaders.maxOpenApps]: value });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ limit: Number(value) });
  });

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
