import { describe, it, expect, vi } from 'vitest';
import {
  scrcpySessionQuerySchema,
  virtualDisplayQuerySchema,
} from '@rebroid/core/contracts/android-runtime';
import { validateRequest } from '../../../common/testing/validate-request';
import type { AndroidAppsViewerService } from '../services/android-apps-viewer.service';
import { AndroidAppsViewerController } from './android-apps-viewer.controller';

const controllerWith = (viewer: Partial<AndroidAppsViewerService>) =>
  new AndroidAppsViewerController(viewer as AndroidAppsViewerService);

describe('virtual display authorization contract', () => {
  it('forwards explicit capability grants', async () => {
    const createVirtualDisplay = vi.fn();
    await controllerWith({ createVirtualDisplay }).createVirtualDisplay(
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
  });

  it('forwards the viewer stream hint when either setting is given', async () => {
    const scrcpySession = vi.fn();
    const controller = controllerWith({ scrcpySession });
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
      await controller.scrcpySession('app', query);
    }
    expect(scrcpySession.mock.calls).toEqual([
      ['app', access, { audio: true, bitrate: 8_000_000 }],
      ['app', access, { audio: false }],
      ['app', access, { audio: false, bitrate: 8_000_000 }],
      ['app', access, undefined],
    ]);
  });
});
