import { describe, it, expect } from 'vitest';
import { Test } from '@nestjs/testing';
import {
  DOCKER_VOLUME_ARCHIVE,
  type DockerVolumeArchivePort,
} from '../../docker/contracts/docker-volume-archive.port';
import { RestoreCliModule } from './restore-cli.module';
import { RestoreStager } from './restore-stager';

describe('RestoreCliModule', () => {
  it('provides the stager and the volume helpers without a database', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [RestoreCliModule],
    }).compile();
    try {
      expect(moduleRef.get(RestoreStager)).toBeInstanceOf(RestoreStager);
      expect(
        moduleRef.get<DockerVolumeArchivePort>(DOCKER_VOLUME_ARCHIVE)
          .importVolume,
      ).toEqual(expect.any(Function));
    } finally {
      await moduleRef.close();
    }
  });
});
