import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { zodToOpenApi } from '../../../common/zod-to-openapi';
import { ExternalAndroidDevicesController } from './external-android-devices.controller';
import type { ExternalAndroidDevice } from './external-android-device.entity';
import { ExternalAndroidDevicesService } from './external-android-devices.service';

const id = '6f1c2f43-2a5c-4f0e-9a4f-0d3c6b1e2a11';
const other = '0b8f7b1e-6d2c-4c1a-8f8e-2f1d3a4b5c6d';
const base = '/devices/external';
const endpoint = '192.168.1.20:5555';

const device: ExternalAndroidDevice = {
  id,
  ownerUserId: 'user-1',
  name: 'Pixel',
  transport: 'tcp',
  selector: endpoint,
  attemptId: null,
  connection: {
    state: 'disconnected',
    failure: null,
    attemptId: null,
    attachmentId: null,
    observedAt: null,
  },
  lastActivityAt: null,
  maxSessionSeconds: null,
  trustDigest: 'digest',
  trustedAt: null,
  trustExpiresAt: null,
  unattendedConnect: true,
  createdAt: new Date('2026-12-01T10:00:00.000Z'),
};
const presented = {
  kind: 'external',
  id,
  name: 'Pixel',
  ownerUserId: 'user-1',
  transport: 'tcp',
  connection: device.connection,
  createdAt: '2026-12-01T10:00:00.000Z',
  remembered: true,
  rememberedUntil: null,
  unattendedConnect: true,
};

describe('ExternalAndroidDevicesController', () => {
  let app: NestFastifyApplication;
  const devices = {
    pairWireless: jest.fn(),
    checkTcpEndpoint: jest.fn(),
    updateTcpPolicy: jest.fn(),
    updateTrustPolicy: jest.fn(),
    forgetTrustOfDevices: jest.fn(),
    register: jest.fn(),
    connect: jest.fn(),
    verify: jest.fn(),
    rememberAttachment: jest.fn(),
    setUnattendedConnect: jest.fn(),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ExternalAndroidDevicesController],
      providers: [
        { provide: ExternalAndroidDevicesService, useValue: devices },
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
    jest.clearAllMocks();
    devices.pairWireless.mockResolvedValue({ status: 'paired' });
    devices.checkTcpEndpoint.mockResolvedValue({ status: 'not_allowed' });
    devices.updateTcpPolicy.mockResolvedValue({ revision: 1, endpoints: [] });
    devices.updateTrustPolicy.mockResolvedValue({ enabled: true, days: 30 });
    devices.forgetTrustOfDevices.mockResolvedValue([device]);
    for (const answer of [
      devices.register,
      devices.connect,
      devices.verify,
      devices.rememberAttachment,
      devices.setUnattendedConnect,
    ])
      answer.mockResolvedValue(device);
  });

  const send = (
    method: 'POST' | 'PUT',
    path: string,
    payload: unknown,
    headers: Record<string, string> = { 'x-rebroid-device-admin': 'true' },
  ) =>
    app.inject({
      method,
      url: `${base}${path}`,
      headers: { 'x-rebroid-device-user': 'user-1', ...headers },
      ...(payload !== undefined && { payload: payload as object }),
    });

  const uuids = (count: number) =>
    Array.from({ length: count }, () => id) as unknown[];
  const usb = { name: 'Pixel', transport: 'usb', candidateId: other };
  const tcp = { name: 'Pixel', transport: 'tcp', endpoint };

  it.each<['POST' | 'PUT', string, string, unknown[]]>([
    [
      'POST',
      '/wireless-pair',
      'Invalid wireless pairing request.',
      [
        {},
        { method: 'code', endpoint, password: '12345' },
        { method: 'code', endpoint: '127.0.0.1:5555', password: '123456' },
        { method: 'code', endpoint, password: '123456', service: 'x' },
        { method: 'qr', service: 'studio-1', password: 'a'.repeat(32) },
      ],
    ],
    [
      'POST',
      '/tcp-check',
      'Invalid connection target.',
      [{}, { endpoint: '1'.repeat(22) }, { endpoint, more: 1 }],
    ],
    [
      'PUT',
      '/tcp-policy',
      'Invalid allowed TCP endpoints.',
      [
        { endpoints: [] },
        { revision: -1, endpoints: [] },
        { revision: 1.5, endpoints: [] },
        { revision: 0, endpoints: ['10.0.0.1/24'] },
        { revision: 0, endpoints: Array(129).fill('10.0.0.0/24') },
      ],
    ],
    [
      'PUT',
      '/trust-policy',
      'Invalid remembered device policy.',
      [
        { enabled: true },
        { enabled: true, days: 8 },
        { enabled: 'yes', days: null },
        { enabled: true, days: 7, more: 1 },
      ],
    ],
    [
      'POST',
      '/remembered/forget',
      'Invalid remembered devices to forget.',
      [{ ids: [] }, { ids: ['device'] }, { ids: uuids(501) }],
    ],
    [
      'POST',
      '',
      'Invalid external device registration.',
      [
        { ...usb, name: ' x ' },
        { ...usb, name: 'x'.repeat(101) },
        { ...usb, candidateId: 'candidate' },
        { ...usb, endpoint },
        { ...tcp, endpoint: '1'.repeat(22) },
        { ...tcp, transport: 'wifi' },
      ],
    ],
    [
      'POST',
      `/${id}/connect`,
      'Invalid TCP connection address.',
      [{ endpoint: 'phone:5555' }, { more: 1 }],
    ],
    [
      'POST',
      `/${id}/verify`,
      'Invalid verification request.',
      [
        { attemptId: 'attempt', proof: 'physical' },
        { attemptId: other, proof: 'trusted' },
        { attemptId: other, proof: 'phone_code', code: '12345' },
      ],
    ],
    [
      'POST',
      `/${id}/trust`,
      'Invalid remembered device request.',
      [{}, { attachmentId: other, unattendedConnect: 'yes' }],
    ],
    [
      'PUT',
      `/${id}/unattended-connect`,
      'Invalid workflow connection setting.',
      [{}, { enabled: 'yes' }, { enabled: true, more: 1 }],
    ],
  ])(
    'refuses a wrong body of %s %s with one sentence',
    async (method, path, message, bodies) => {
      for (const body of bodies) {
        const response = await send(method, path, body);
        // Nothing else, so no `fields` either.
        expect(response.json()).toEqual({
          statusCode: 400,
          error: 'Bad Request',
          message,
        });
      }
      for (const operation of Object.values(devices))
        expect(operation).not.toHaveBeenCalled();
    },
  );

  it.each<['POST' | 'PUT', string]>([
    ['PUT', '/tcp-policy'],
    ['PUT', '/trust-policy'],
    ['POST', '/remembered/forget'],
  ])(
    'refuses other accounts at %s %s before it reads the body',
    async (method, path) => {
      const response = await send(method, path, { wrong: true }, {});
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({
        message: 'Platform administrator required.',
      });
    },
  );

  it('registers a USB and a TCP device with the name trimmed', async () => {
    for (const body of [usb, tcp]) {
      const response = await send('POST', '', { ...body, name: ' Pixel ' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual(presented);
      expect(devices.register).toHaveBeenLastCalledWith(
        body,
        expect.objectContaining({ userId: 'user-1' }),
      );
    }
  });

  it('leaves the judgement of an address to the policy', async () => {
    const response = await send('POST', '/tcp-check', { endpoint: 'phone' });
    expect(response.json()).toEqual({ status: 'not_allowed' });
    expect(devices.checkTcpEndpoint).toHaveBeenCalledWith(
      'phone',
      expect.anything(),
    );
  });

  it('connects without a body and checks the session timeout', async () => {
    const timeout = 'x-rebroid-max-session-seconds';
    expect((await send('POST', `/${id}/connect`, undefined)).json()).toEqual(
      presented,
    );
    expect(devices.connect).toHaveBeenCalledWith(
      id,
      expect.anything(),
      undefined,
      undefined,
      undefined,
    );
    const response = await send(
      'POST',
      `/${id}/connect`,
      { endpoint },
      { [timeout]: 'soon' },
    );
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      message: 'Invalid session timeout.',
    });
  });

  it('passes on what the other requests carry', async () => {
    const pairing = { method: 'code', endpoint, password: '123456' };
    await send('POST', '/wireless-pair', pairing);
    expect(devices.pairWireless).toHaveBeenCalledWith(
      pairing,
      expect.anything(),
    );
    await send('PUT', '/tcp-policy', { revision: 2, endpoints: [endpoint] });
    expect(devices.updateTcpPolicy).toHaveBeenCalledWith(2, [endpoint]);
    await send('PUT', '/trust-policy', { enabled: true, days: null });
    expect(devices.updateTrustPolicy).toHaveBeenCalledWith({
      enabled: true,
      days: null,
    });
    await send('POST', '/remembered/forget', { ids: uuids(500) });
    expect(devices.forgetTrustOfDevices).toHaveBeenCalledWith(
      uuids(500),
      expect.anything(),
    );
    await send('POST', `/${id}/verify`, {
      attemptId: other,
      proof: 'phone_code',
      code: '123456',
    });
    expect(devices.verify).toHaveBeenCalledWith(
      id,
      other,
      'phone_code',
      expect.anything(),
      '123456',
    );
    await send('POST', `/${id}/trust`, {
      attachmentId: other,
      unattendedConnect: true,
    });
    expect(devices.rememberAttachment).toHaveBeenCalledWith(
      id,
      other,
      expect.anything(),
      true,
    );
    await send('PUT', `/${id}/unattended-connect`, { enabled: false });
    expect(devices.setUnattendedConnect).toHaveBeenCalledWith(
      id,
      expect.anything(),
      false,
    );
  });

  it('describes every body and answer by schemas the document has', () => {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
      { standardSchemaConverter: zodToOpenApi },
    );
    const schemas = document.components?.schemas ?? {};
    const references = [
      ...JSON.stringify(document).matchAll(/"\$ref":"([^"]+)"/g),
    ].map(([, reference]) => reference);
    expect(references).toContain(
      '#/components/schemas/RegisterExternalAndroidDeviceDto',
    );
    for (const reference of references)
      expect(Object.keys(schemas)).toContain(
        reference.replace('#/components/schemas/', ''),
      );
    expect(schemas.RegisterExternalAndroidDeviceDto).toMatchObject({
      oneOf: [
        { $ref: '#/components/schemas/RegisterUsbExternalAndroidDeviceDto' },
        { $ref: '#/components/schemas/RegisterTcpExternalAndroidDeviceDto' },
      ],
    });
  });
});
