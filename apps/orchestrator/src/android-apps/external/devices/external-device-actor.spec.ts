import type { INestApplication } from '@nestjs/common';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import {
  externalDeviceActor,
  externalDeviceUser,
} from './external-device-actor';
import { ExternalAndroidDevicesController } from './external-android-devices.controller';
import { ExternalAndroidDevicesService } from './external-android-devices.service';
import { ExternalDeviceViewerController } from './external-device-viewer.controller';
import { ExternalDeviceViewerService } from './external-device-viewer.service';

describe('external device actor headers', () => {
  it('reads permissions only from the exact value "true"', () => {
    expect(
      externalDeviceActor({
        'x-rebroid-device-user': 'user-1',
        'x-rebroid-device-admin': 'TRUE',
        'x-rebroid-device-enroll': '1',
        'x-rebroid-device-use': ['true'],
      }),
    ).toEqual({
      userId: 'user-1',
      administrator: false,
      canEnroll: false,
      canUse: false,
    });
    expect(
      externalDeviceActor({
        'x-rebroid-device-user': 'user-1',
        'x-rebroid-device-admin': 'true',
        'x-rebroid-device-enroll': 'true',
        'x-rebroid-device-use': 'true',
      }),
    ).toEqual({
      userId: 'user-1',
      administrator: true,
      canEnroll: true,
      canUse: true,
    });
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['repeated', ['user-1', 'user-2']],
    ['too long', 'u'.repeat(201)],
  ])('requires an account when the user header is %s', (_label, user) => {
    expect(() =>
      externalDeviceActor({
        'x-rebroid-device-user': user,
        'x-rebroid-device-admin': 'true',
      }),
    ).toThrow('External device account required.');
    expect(() => externalDeviceUser(user as string, 'true')).toThrow(
      'External device owner required.',
    );
  });

  it('accepts the longest allowed account id', () => {
    const userId = 'u'.repeat(200);
    expect(externalDeviceActor({ 'x-rebroid-device-user': userId })).toEqual(
      expect.objectContaining({ userId }),
    );
    expect(externalDeviceUser(userId, 'true')).toBe(userId);
  });

  it('requires the use permission for a viewer user', () => {
    for (const canUse of [undefined, '', 'false', 'TRUE', '1'])
      expect(() => externalDeviceUser('user-1', canUse)).toThrow(
        'External device use permission is required.',
      );
  });
});

describe('external device controllers', () => {
  let app: INestApplication;
  const devices = { list: jest.fn(async () => []) };
  const viewer = { target: jest.fn(async () => ({})) };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        ExternalAndroidDevicesController,
        ExternalDeviceViewerController,
      ],
      providers: [
        { provide: ExternalAndroidDevicesService, useValue: devices },
        { provide: ExternalDeviceViewerService, useValue: viewer },
      ],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await (app as NestFastifyApplication)
      .getHttpAdapter()
      .getInstance()
      .ready();
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  const inject = (url: string, headers: Record<string, string>) =>
    (app as NestFastifyApplication).inject({ method: 'GET', url, headers });

  it('passes the parsed actor to the device service', async () => {
    const response = await inject('/devices/external', {
      'x-rebroid-device-user': 'user-1',
      'x-rebroid-device-use': 'true',
      'x-rebroid-device-admin': 'yes',
    });
    expect(response.statusCode).toBe(200);
    expect(devices.list).toHaveBeenCalledWith({
      userId: 'user-1',
      administrator: false,
      canEnroll: false,
      canUse: true,
    });
  });

  it('rejects a device request without an account', async () => {
    const response = await inject('/devices/external', {
      'x-rebroid-device-admin': 'true',
    });
    expect(response.statusCode).toBe(401);
    expect(devices.list).not.toHaveBeenCalled();
  });

  it('requires an account and the use permission for viewer access', async () => {
    const url = `/devices/external/${randomUUID()}/attachments/${randomUUID()}`;
    expect(
      (await inject(url, { 'x-rebroid-device-use': 'true' })).statusCode,
    ).toBe(401);
    expect(
      (
        await inject(url, {
          'x-rebroid-device-user': 'user-1',
          'x-rebroid-device-admin': 'true',
        })
      ).statusCode,
    ).toBe(403);
    expect(viewer.target).not.toHaveBeenCalled();

    const response = await inject(url, {
      'x-rebroid-device-user': 'user-1',
      'x-rebroid-device-use': 'true',
      'x-rebroid-device-admin': 'True',
    });
    expect(response.statusCode).toBe(200);
    expect(viewer.target).toHaveBeenCalledWith(
      expect.any(String),
      'user-1',
      expect.any(String),
      false,
    );
  });
});
