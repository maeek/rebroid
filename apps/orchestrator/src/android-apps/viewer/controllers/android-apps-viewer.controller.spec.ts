import { Test } from '@nestjs/testing';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import {
  scrcpySessionQuerySchema,
  virtualDisplayQuerySchema,
} from '@rebroid/core/contracts/android-runtime';
import { validateRequest } from '../../../common/testing/validate-request';
import { zodToOpenApi } from '@rebroid/core/contracts/openapi';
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
        { standardSchemaConverter: zodToOpenApi },
      );
      const operation = doc.paths['/devices/{id}/viewer/displays'].post!;
      expect(operation.parameters).toEqual(
        expect.arrayContaining(
          ['control', 'clipboard', 'screenshot'].map((name) =>
            expect.objectContaining({ name, in: 'query', required: false }),
          ),
        ),
      );
      await module
        .get(AndroidAppsViewerController)
        .createVirtualDisplay(
          'app',
          await validateRequest(
            virtualDisplayQuerySchema,
            { control: 'true', clipboard: 'false' },
            'query',
          ),
        );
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
        { standardSchemaConverter: zodToOpenApi },
      );
      expect(doc.paths['/devices/{id}/viewer/session'].get!.parameters).toEqual(
        expect.arrayContaining(
          ['control', 'clipboard', 'screenshot', 'bitrate', 'audio'].map(
            (name) =>
              expect.objectContaining({ name, in: 'query', required: false }),
          ),
        ),
      );
      const controller = module.get(AndroidAppsViewerController);
      const access = { control: true, clipboard: false, screenshot: false };
      for (const stream of [
        { bitrate: '8000000', audio: 'true' },
        { audio: 'false' },
        { bitrate: '8000000' },
        {},
      ]) {
        const query = await validateRequest(
          scrcpySessionQuerySchema,
          { control: 'true', clipboard: 'false', ...stream },
          'query',
        );
        controller.scrcpySession('app', query);
      }
      expect(scrcpySession.mock.calls).toEqual([
        ['app', access, { audio: true, bitrate: 8_000_000 }],
        ['app', access, { audio: false }],
        ['app', access, { audio: false, bitrate: 8_000_000 }],
        ['app', access, undefined],
      ]);
    } finally {
      await app.close();
    }
  });
});
