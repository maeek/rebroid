import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { ExternalDeviceViewerController } from './external-device-viewer.controller';
import { ExternalDeviceViewerService } from './external-device-viewer.service';

const id = '6f1c2f43-2a5c-4f0e-9a4f-0d3c6b1e2a11';
const attachmentId = '0b8f7b1e-6d2c-4c1a-8f8e-2f1d3a4b5c6d';
const session = {
  id: attachmentId,
  viewerPath: '/external-display/viewer/display?session=1',
  audioSupported: true,
  display: 'dex',
  displaySize: { width: 1920, height: 1080, dpi: 160 },
};

describe('ExternalDeviceViewerController', () => {
  let app: NestFastifyApplication;
  const viewer = { open: jest.fn() };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ExternalDeviceViewerController],
      providers: [{ provide: ExternalDeviceViewerService, useValue: viewer }],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(() => app.close());
  beforeEach(() => viewer.open.mockReset().mockResolvedValue(session));

  const open = (payload: unknown) =>
    app.inject({
      method: 'POST',
      url: `/devices/external/${id}/viewer`,
      headers: {
        'x-rebroid-device-user': 'user-1',
        'x-rebroid-device-use': 'true',
      },
      payload: payload as object,
    });

  it('opens a viewer with the grants and the display asked for', async () => {
    const response = await open({
      attachmentId,
      grants: ['control', 'screenshot'],
      display: 'dex',
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual(session);
    expect(viewer.open).toHaveBeenCalledWith(
      id,
      'user-1',
      attachmentId,
      ['control', 'screenshot'],
      false,
      'dex',
    );
  });

  it.each([
    ['no attachment', { grants: [] }],
    ['a wrong attachment', { attachmentId: 'attachment', grants: [] }],
    ['no grants', { attachmentId }],
    ['an unknown grant', { attachmentId, grants: ['audio'] }],
    ['too many grants', { attachmentId, grants: Array(4).fill('control') }],
    ['an unknown display', { attachmentId, grants: [], display: 'wall' }],
    ['an unknown field', { attachmentId, grants: [], more: 1 }],
  ])('refuses %s with one sentence', async (_label, payload) => {
    expect((await open(payload)).json()).toEqual({
      statusCode: 400,
      error: 'Bad Request',
      message: 'A verified attachment is required.',
    });
    expect(viewer.open).not.toHaveBeenCalled();
  });
});
