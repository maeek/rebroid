import { describe, it, expect, vi } from 'vitest';
import { shortenDelays } from '../../../../../../test/shorten-timers';
import { ConfigService } from '@nestjs/config';
import type { AndroidApplication } from '../../android-application.entity';
import type { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import type { AndroidAppsStateWriter } from '../../common/services/android-apps-state-writer.service';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import type { AndroidAppsDisplaySidecarService } from './android-apps-display-sidecar.service';
import type { AndroidAppsViewerNetworkService } from './android-apps-viewer-network.service';
import { AndroidAppsViewerService } from './android-apps-viewer.service';

const app = {
  id: 'app-1',
  containerId: 'container-1',
  containerName: 'runtime-app-1',
  adbPort: 5555,
  scrcpyTransport: 'websocket',
  status: AndroidApplicationStatus.Running,
} as AndroidApplication;

const target = {
  adbHost: '172.20.0.3',
  udid: '172.20.0.3:5555',
  key: 'target',
  viewerTarget: {
    configured: true,
    connected: true,
    message: 'device',
    error: null,
  },
};

function setup() {
  const network = {
    prepareViewerTarget: vi.fn().mockResolvedValue(target),
    invalidateViewerTarget: vi.fn(),
  };
  const sidecar = {
    tryCreateSessionForPreparedTarget: vi
      .fn()
      .mockResolvedValue({ id: 'display-session-1' }),
  };
  const viewer = new AndroidAppsViewerService(
    new ConfigService({ app: { displaySidecar: { player: 'webcodecs' } } }),
    sidecar as unknown as AndroidAppsDisplaySidecarService,
    {
      getStored: vi.fn().mockResolvedValue(app),
    } as unknown as AndroidAppsQueryService,
    {
      recordViewerActivity: vi.fn().mockResolvedValue(new Date()),
    } as unknown as AndroidAppsStateWriter,
    network as unknown as AndroidAppsViewerNetworkService,
  );
  return { viewer, network, sidecar };
}

describe('AndroidAppsViewerService', () => {
  it('retries a transient preparation error during viewer bootstrap', async () => {
    shortenDelays();
    const { viewer, network, sidecar } = setup();
    network.prepareViewerTarget.mockRejectedValueOnce(
      new Error('socket hang up'),
    );

    await expect(viewer.scrcpySession(app.id)).resolves.toMatchObject({
      viewerTargetConnected: true,
    });
    expect(network.prepareViewerTarget).toHaveBeenCalledTimes(2);
    expect(sidecar.tryCreateSessionForPreparedTarget).toHaveBeenCalledWith(
      app,
      target.udid,
      expect.any(Array),
      undefined,
    );
  });

  it('invalidates the prepared target when the display session cannot be minted', async () => {
    const { viewer, network, sidecar } = setup();
    sidecar.tryCreateSessionForPreparedTarget.mockResolvedValueOnce(null);
    await viewer.scrcpySession(app.id);
    expect(network.invalidateViewerTarget).toHaveBeenCalledWith(target);
  });

  it("passes the viewer's stream to the display session for pre-warming", async () => {
    const { viewer, sidecar } = setup();
    const prewarm = { bitrate: 8_000_000, audio: false };
    await viewer.scrcpySession(app.id, { control: true }, prewarm);
    expect(sidecar.tryCreateSessionForPreparedTarget).toHaveBeenCalledWith(
      app,
      target.udid,
      ['video', 'audio', 'control'],
      prewarm,
    );
  });
});
