import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { requestValidation } from '../testing/request-validation';
import { MachineTuningService } from '../tuning/machine-tuning.service';
import { MachineTuningController } from './machine-tuning.controller';

const url =
  '/virtual-machines/hosts/a/machines/a0000000-0000-4000-8000-000000000001/tuning';
const headers = {
  'x-rebroid-vm-user': 'admin',
  'x-rebroid-vm-scope': 'all',
};
const inbound = { average: 1000, peak: 0, burst: 0 };

describe('machine tuning routes', () => {
  let server: NestFastifyApplication;
  const update = jest.fn();

  beforeEach(async () => {
    update.mockReset().mockResolvedValue({});
    const module = await Test.createTestingModule({
      controllers: [MachineTuningController],
      providers: [
        { provide: MachineTuningService, useValue: { update } },
        {
          provide: FeatureFlagsService,
          useValue: { assertEnabled: () => undefined },
        },
      ],
    }).compile();
    server = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    server.useGlobalPipes(requestValidation());
    await server.init();
    await server.getHttpAdapter().getInstance().ready();
  });

  afterEach(() => server.close());

  const patch = (payload: object) =>
    server.inject({ method: 'PATCH', url, headers, payload });

  it('passes the change on with MAC addresses in lower case and without an empty group', async () => {
    const change = {
      scope: 'both',
      vcpuPins: [{ vcpu: 0, cpus: [0, 1] }],
      scheduler: { vcpuQuota: -1 },
      memoryLimits: { hardLimitKib: null },
      disks: [
        { target: 'vda', limits: { totalBytesSec: 0 }, groupName: '' },
        { target: 'vdb', groupName: 'fast' },
      ],
    };
    const response = await patch({
      ...change,
      interfaces: [{ mac: '52:54:00:AA:BB:CC', inbound, outbound: null }],
    });

    expect(response.statusCode).toBe(200);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        caller: { userId: 'admin', scope: 'all' },
      }),
      expect.anything(),
      {
        ...change,
        interfaces: [{ mac: '52:54:00:aa:bb:cc', inbound, outbound: null }],
        disks: [
          { target: 'vda', limits: { totalBytesSec: 0 } },
          { target: 'vdb', groupName: 'fast' },
        ],
      },
    );
  });

  it.each([
    ['scheduler', { scheduler: { cpuShare: 1 } }],
    ['memoryLimits', { memoryLimits: { hardLimitKib: 1.5 } }],
    ['disks', { disks: [{ target: 'vda', limits: { more: 1 } }] }],
    ['interfaces', { interfaces: [[]] }],
    ['emulatorPin', { emulatorPin: null }],
  ])('refuses a change with a wrong %s', async (field, part) => {
    const response = await patch({ scope: 'live', ...part });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ fields: [field] });
    expect(update).not.toHaveBeenCalled();
  });
});
