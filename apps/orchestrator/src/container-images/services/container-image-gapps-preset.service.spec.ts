import { describe, it, expect } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DockerResourceRuntimePort } from '../../docker/contracts/docker-resource-runtime.port';
import { ContainerImageGappsPresetService } from './container-image-gapps-preset.service';

describe('ContainerImageGappsPresetService', () => {
  const service = new ContainerImageGappsPresetService(
    {} as ConfigService,
    {} as DockerResourceRuntimePort,
  );

  it.each([null, '12'])(
    'rejects unsupported persisted Android version %s',
    (version) => {
      expect(() => service.getPreset(version)).toThrow(
        'Unsupported Android version',
      );
    },
  );

  it('pins the Android-Generic source for Android 16', () => {
    expect(service.getPreset('16')).toMatchObject({
      baseImage: 'redroid/redroid:16.0.0-latest',
      sourceRepository: 'https://gitlab.com/android-generic/vendor_gapps.git',
      sourceBranch: 'dev/baklava',
      sourceLink:
        'https://gitlab.com/android-generic/vendor_gapps/-/tree/3cabab37ce0f9d34065e6cf549c72b188a0c3018',
      defaultTargetImage: 'local/redroid-gapps:16',
    });
  });

  it.each([
    ['15', 'vic'],
    ['14', 'upsilon'],
    ['13', 'tau'],
  ] as const)(
    'maps Android %s to %s and the official ReDroid base',
    (androidVersion, sourceBranch) => {
      expect(service.getPreset(androidVersion)).toMatchObject({
        androidVersion,
        baseImage: `redroid/redroid:${androidVersion}.0.0-latest`,
        sourceBranch,
        sourceRepository: 'https://gitlab.com/MindTheGapps/vendor_gapps.git',
        sourceLink: `https://gitlab.com/MindTheGapps/vendor_gapps/-/tree/${sourceBranch}`,
        defaultTargetImage: `local/redroid-gapps:${androidVersion}`,
      });
    },
  );
});
