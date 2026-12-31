import { describe, it, expect } from 'vitest';
import { AndroidApplicationLifecycleStage } from '../../contracts/android-application-status';
import { parseImagePullProgress } from './android-apps-status.utils';

describe('android apps status utilities', () => {
  it('parses image pull progress when the lifecycle stage matches', () => {
    expect(
      parseImagePullProgress(
        'Downloading 50mb/100mb sha256:abc123',
        AndroidApplicationLifecycleStage.ImagePulling,
      ),
    ).toEqual({
      status: 'Downloading',
      current: '50 MB',
      total: '100 MB',
      layerId: 'sha256:abc123',
      percent: 50,
    });
  });

  it('returns null for non-pull stages or invalid progress messages', () => {
    expect(
      parseImagePullProgress(
        'Downloading 50mb/100mb sha256:abc123',
        AndroidApplicationLifecycleStage.AndroidBooting,
      ),
    ).toBeNull();
    expect(
      parseImagePullProgress(
        'unstructured status text',
        AndroidApplicationLifecycleStage.ImagePulling,
      ),
    ).toBeNull();
  });
});
