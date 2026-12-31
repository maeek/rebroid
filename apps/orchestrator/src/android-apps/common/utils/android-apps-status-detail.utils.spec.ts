import { describe, it, expect } from 'vitest';
import type { AndroidApplication } from '../../android-application.entity';
import {
  AndroidApplicationLifecycleStage as Stage,
  AndroidApplicationStatus,
} from '../../contracts/android-application-status';
import { deriveStatusDetail } from './android-apps-status-detail.utils';

const app = (patch: Partial<AndroidApplication>) =>
  ({
    status: AndroidApplicationStatus.Provisioning,
    lifecycleStage: Stage.Queued,
    statusMessage: null,
    recreateContainerOnNextStart: false,
    failure: null,
    containerImage: 'redroid:14',
    volumeName: 'vol-1',
    networkName: 'net-1',
    containerName: 'ctr-1',
    ...patch,
  }) as AndroidApplication;

describe('deriveStatusDetail', () => {
  it('reports a required recreate before the stage', () => {
    expect(
      deriveStatusDetail(
        app({
          status: AndroidApplicationStatus.Stopped,
          lifecycleStage: Stage.Stopped,
          recreateContainerOnNextStart: true,
        }),
      ),
    ).toEqual({
      code: 'stopped_recreate_required',
      title: 'Stopped',
      description:
        'Runtime settings changed. A new container will be created on next start.',
      tone: 'warning',
    });
  });

  it('reports errors without the status message', () => {
    expect(
      deriveStatusDetail(
        app({ lifecycleStage: Stage.Error, statusMessage: 'boom' }),
      ),
    ).toEqual({
      code: 'error',
      title: 'App failed',
      description: null,
      tone: 'error',
    });
  });

  it('fills stage fallbacks from the application', () => {
    expect(
      deriveStatusDetail(app({ lifecycleStage: Stage.ImagePulling })),
    ).toEqual({
      code: Stage.ImagePulling,
      title: 'Pulling image',
      description: 'Pulling redroid:14.',
      tone: 'progress',
    });
    expect(deriveStatusDetail(app({ lifecycleStage: Stage.Ready }))).toEqual(
      expect.objectContaining({ tone: 'success' }),
    );
  });

  it('prefers the trimmed status message and titles remote access', () => {
    expect(
      deriveStatusDetail(
        app({
          lifecycleStage: Stage.AndroidBooting,
          statusMessage: ' Preparing Android remote access. ',
        }),
      ),
    ).toEqual({
      code: Stage.AndroidBooting,
      title: 'Preparing Android remote access',
      description: 'Preparing Android remote access.',
      tone: 'progress',
    });
  });

  it('labels unknown stages', () => {
    expect(
      deriveStatusDetail(app({ lifecycleStage: 'cold_storage' as Stage })),
    ).toEqual({
      code: 'unknown',
      title: expect.any(String),
      description: null,
      tone: 'neutral',
    });
  });
});
