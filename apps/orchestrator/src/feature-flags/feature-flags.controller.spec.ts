import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { HttpValidationPipe } from '../common/http-validation.pipe';
import { featureFlagKeys } from './feature-flag.registry';
import { FeatureFlagsController } from './feature-flags.controller';
import { FeatureFlagsService } from './feature-flags.service';

const change = { key: 'feature.ocr', enabled: false };

describe('feature routes', () => {
  let server: NestFastifyApplication;
  const features = {
    update: jest.fn(),
    reset: jest.fn(),
    previewDisableImpact: jest.fn(),
    applyUsageSetup: jest.fn(),
  };

  beforeEach(async () => {
    for (const method of Object.values(features))
      method.mockReset().mockResolvedValue({});
    const module = await Test.createTestingModule({
      controllers: [FeatureFlagsController],
      providers: [{ provide: FeatureFlagsService, useValue: features }],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    server.useGlobalPipes(new HttpValidationPipe());
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(() => server.close());

  const send = (method: 'PATCH' | 'POST', url: string, payload?: object) =>
    server.inject({ method, url, payload });

  it('passes valid bodies on', async () => {
    const update = { revision: 3, changes: [change] };
    expect((await send('PATCH', '/features', update)).statusCode).toBe(200);
    expect(features.update).toHaveBeenCalledWith(update);

    await send('POST', '/features/reset', { revision: 3 });
    expect(features.reset).toHaveBeenCalledWith(3);

    await send('POST', '/features/impact', { changes: [change] });
    expect(features.previewDisableImpact).toHaveBeenCalledWith([change]);

    const setup = { revision: 0, selection: ['docker'], completedBy: 'admin' };
    await send('POST', '/features/usage-setup', setup);
    expect(features.applyUsageSetup).toHaveBeenCalledWith(setup);
  });

  it.each([
    ['an unknown key', { changes: [{ ...change, key: 'feature.no' }] }],
    ['no change', { changes: [] }],
    [
      'more changes than features',
      { changes: [...featureFlagKeys, 'feature.ocr'].map(() => change) },
    ],
    ['an unknown field in a change', { changes: [{ ...change, more: 1 }] }],
  ])('refuses %s and names the changes', async (_name, body) => {
    const update = await send('PATCH', '/features', { revision: 0, ...body });
    expect(update.statusCode).toBe(400);
    expect(update.json()).toMatchObject({ fields: ['changes'] });
    const impact = await send('POST', '/features/impact', body);
    expect(impact.statusCode).toBe(400);
    expect(impact.json()).toMatchObject({ fields: ['changes'] });
    expect(features.update).not.toHaveBeenCalled();
    expect(features.previewDisableImpact).not.toHaveBeenCalled();
  });

  it.each([
    ['PATCH', '/features', { revision: -1, changes: [change] }, ['revision']],
    ['PATCH', '/features', undefined, ['revision', 'changes']],
    ['POST', '/features/reset', { revision: 1.5 }, ['revision']],
    ['POST', '/features/reset', { revision: 1, more: 1 }, ['more']],
    [
      'POST',
      '/features/usage-setup',
      { revision: 0, selection: ['kubernetes'] },
      ['selection'],
    ],
  ] as const)(
    'refuses a wrong body: %s %s %j',
    async (method, url, body, fields) => {
      const response = await send(method, url, body);
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ fields });
    },
  );
});
