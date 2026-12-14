import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { AndroidAppsViewerController } from './android-apps-viewer.controller';
import { AndroidAppsViewerService } from '../services/android-apps-viewer.service';

describe('virtual display authorization contract', () => {
  it('documents and forwards explicit capability grants', async () => {
    const createVirtualDisplay = jest.fn();
    const module = await Test.createTestingModule({
      controllers: [AndroidAppsViewerController],
      providers: [
        {
          provide: AndroidAppsViewerService,
          useValue: { createVirtualDisplay },
        },
      ],
    }).compile();
    const app = module.createNestApplication(new FastifyAdapter());
    try {
      const doc = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().build(),
      );
      const operation = doc.paths['/devices/{id}/viewer/displays'].post!;
      expect(operation.parameters).toEqual(
        expect.arrayContaining(
          ['control', 'clipboard', 'screenshot'].map((name) =>
            expect.objectContaining({ name, in: 'query' }),
          ),
        ),
      );
      await module
        .get(AndroidAppsViewerController)
        .createVirtualDisplay('app', 'true', 'false', 'false');
      expect(createVirtualDisplay).toHaveBeenCalledWith('app', {
        control: true,
        clipboard: false,
        screenshot: false,
      });
    } finally {
      await app.close();
    }
  });

  it('forwards the viewer stream hint when either setting is given', async () => {
    const scrcpySession = jest.fn();
    const module = await Test.createTestingModule({
      controllers: [AndroidAppsViewerController],
      providers: [
        { provide: AndroidAppsViewerService, useValue: { scrcpySession } },
      ],
    }).compile();
    const app = module.createNestApplication(new FastifyAdapter());
    try {
      const doc = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().build(),
      );
      expect(doc.paths['/devices/{id}/viewer/session'].get!.parameters).toEqual(
        expect.arrayContaining(
          ['bitrate', 'audio'].map((name) =>
            expect.objectContaining({ name, in: 'query', required: false }),
          ),
        ),
      );
      const controller = module.get(AndroidAppsViewerController);
      const access = { control: true, clipboard: false, screenshot: false };
      controller.scrcpySession(
        'app',
        'true',
        'false',
        'false',
        '8000000',
        'true',
      );
      controller.scrcpySession(
        'app',
        'true',
        'false',
        'false',
        'fast',
        'false',
      );
      controller.scrcpySession('app', 'true', 'false', 'false', '8000000');
      controller.scrcpySession('app', 'true', 'false', 'false', '1.5');
      controller.scrcpySession('app', 'true', 'false', 'false');
      expect(scrcpySession.mock.calls).toEqual([
        ['app', access, { audio: true, bitrate: 8_000_000 }],
        ['app', access, { audio: false }],
        ['app', access, { audio: false, bitrate: 8_000_000 }],
        ['app', access, undefined],
        ['app', access, undefined],
      ]);
    } finally {
      await app.close();
    }
  });
});
