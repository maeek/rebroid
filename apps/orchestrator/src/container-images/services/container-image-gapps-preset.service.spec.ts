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
});
