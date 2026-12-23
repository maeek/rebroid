import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { externalAdminSessionSchema } from '@rebroid/core/contracts/external-devices';
import { ExternalAdbBrokerClient } from './external-adb-broker.client';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import { ExternalViewerAdministrationController } from './external-viewer-administration.controller';

const url = '/devices/external/viewer-sessions';
const deviceId = '6f1c2f43-2a5c-4f0e-9a4f-0d3c6b1e2a11';
const times = {
  createdAt: '2026-12-01T10:00:00.000Z',
  lastActivityAt: '2026-12-01T10:01:00.000Z',
  expiresAt: '2026-12-01T11:00:00.000Z',
};
const session = {
  id: '0b8f7b1e-6d2c-4c1a-8f8e-2f1d3a4b5c6d',
  appId: deviceId,
  ownerUserId: 'user-1',
  runtimeId: deviceId,
  status: 'active',
  capabilities: ['video'],
  ...times,
};

describe('ExternalViewerAdministrationController', () => {
  let app: NestFastifyApplication;
  const broker = {
    enabled: true,
    listViewers: jest.fn(),
    revokeViewers: jest.fn(),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ExternalViewerAdministrationController],
      providers: [
        { provide: ExternalAdbBrokerClient, useValue: broker },
        {
          provide: ExternalAndroidDevicesService,
          useValue: { list: async () => [{ id: deviceId, name: 'Pixel' }] },
        },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(() => app.close());
  beforeEach(() => {
    broker.enabled = true;
    broker.listViewers.mockReset().mockResolvedValue({ items: [session] });
    broker.revokeViewers.mockReset().mockResolvedValue({ released: 2 });
  });

  const revoke = (payload: unknown) =>
    app.inject({
      method: 'POST',
      url: `${url}/revoke`,
      payload: payload as object,
    });

  it('answers sessions in the shape web reads', async () => {
    const [answer] = (await app.inject({ method: 'GET', url })).json() as [
      unknown,
    ];
    expect(answer).toEqual({
      id: session.id,
      provider: 'external',
      applicationId: deviceId,
      deviceName: 'Pixel',
      ownerUserId: 'user-1',
      status: 'active',
      capabilities: ['video'],
      ...times,
    });
    expect(externalAdminSessionSchema.parse(answer)).toEqual(answer);
  });

  it('revokes the viewers of up to 256 accounts', async () => {
    const ownerUserIds = Array(256).fill('u'.repeat(200)) as string[];
    expect((await revoke({ ownerUserIds })).json()).toEqual({ released: 2 });
    expect(broker.revokeViewers).toHaveBeenCalledWith(ownerUserIds);

    broker.enabled = false;
    expect((await revoke({ ownerUserIds })).json()).toEqual({ released: 0 });
    expect(broker.revokeViewers).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['no accounts', { ownerUserIds: [] }],
    ['an empty account', { ownerUserIds: [''] }],
    ['a long account', { ownerUserIds: ['u'.repeat(201)] }],
    ['too many accounts', { ownerUserIds: Array(257).fill('alice') }],
    ['an unknown field', { ownerUserIds: ['alice'], more: 1 }],
  ])('refuses %s with one sentence', async (_label, payload) => {
    expect((await revoke(payload)).json()).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'Viewer owners are required.',
    });
    expect(broker.revokeViewers).not.toHaveBeenCalled();
  });
});
