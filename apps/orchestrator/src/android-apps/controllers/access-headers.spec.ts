import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Controller, Get } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { serveControllers } from '../../feature-flags/testing/serve-controllers';
import type { ApplicationImageAccess } from '../lifecycle/utils/application-image-access';
import { RuntimeFileScopeHeader } from '../runtime/controllers/runtime-file-scope-header';
import type { RuntimeFileScope } from '../runtime/utils/runtime-file-path';
import { ImageAccess } from './application-image-access-header';

@Controller()
class AccessController {
  @Get('access')
  access(
    @ImageAccess() image: ApplicationImageAccess,
    @RuntimeFileScopeHeader() files: RuntimeFileScope,
  ) {
    return { image, files };
  }
}

describe('the access that web grants in headers', () => {
  let app: NestFastifyApplication;
  const read = (headers: Record<string, string>) =>
    app.inject({ url: '/access', headers });

  beforeAll(async () => {
    app = await serveControllers({
      controllers: [AccessController],
    });
  });

  afterAll(() => app.close());

  it('grants the least when the headers are missing', async () => {
    const response = await read({});
    expect(response.json()).toEqual({ image: 'none', files: 'shared-storage' });
  });

  it('grants what the headers say', async () => {
    const response = await read({
      'x-rebroid-image-access': 'admin',
      'x-rebroid-file-scope': 'all',
    });
    expect(response.json()).toEqual({ image: 'admin', files: 'all' });
  });

  it.each(['x-rebroid-image-access', 'x-rebroid-file-scope'])(
    'refuses an unknown %s',
    async (name) => {
      expect((await read({ [name]: 'root' })).statusCode).toBe(400);
    },
  );
});
