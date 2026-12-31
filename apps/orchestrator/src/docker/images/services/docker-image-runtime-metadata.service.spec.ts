import { describe, it, expect, vi } from 'vitest';
import { DockerImageRuntimeMetadataService } from './docker-image-runtime-metadata.service';

const image = (id: string, tag: string) => ({
  id,
  shortId: id.slice(0, 12),
  repoTags: [tag],
  repoDigests: [],
  sizeBytes: 1,
  sharedSizeBytes: 0,
  virtualSizeBytes: 1,
  createdAt: new Date(0).toISOString(),
  labels: {},
  managed: false,
  containers: 0,
});

describe('DockerImageRuntimeMetadataService', () => {
  it.each([false, true])(
    'resolves shared IDs consistently regardless of row order (reversed=%s)',
    async (reverse) => {
      const tagged = {
        ...image('sha256:one', 'example/one:a'),
        repoTags: ['example/one:b', 'example/one:a'],
      };
      const records = tagged.repoTags.map((imageRef, index) => ({
        imageRef,
        imageId: tagged.id,
        runtimeKind: 'redroid',
        androidVersion: String(15 - index),
        architecture: 'amd64',
        gmsMode: 'none',
        signatureSpoofing: 'external_required',
      }));
      const getMany = vi
        .fn()
        .mockResolvedValue(reverse ? records.slice().reverse() : records);
      const createQueryBuilder = () => ({
        addCommonTableExpression: () => ({
          where: () => ({ getMany }),
        }),
      });
      const service = new DockerImageRuntimeMetadataService({
        createQueryBuilder,
      } as never);
      const untagged = { ...tagged, repoTags: [] };

      const [bulk] = await service.enrichPlatformImages([tagged]);
      expect(bulk?.runtimeMetadata.androidVersion).toBe('14');
      await expect(service.enrichPlatformImage(tagged)).resolves.toEqual(bulk);
      await expect(
        service.enrichPlatformImage(tagged, 'example/one:b'),
      ).resolves.toMatchObject({
        runtimeMetadata: { androidVersion: '15' },
      });
      await expect(
        service.resolveForReference(tagged.id, { imageId: tagged.id }),
      ).resolves.toMatchObject({
        metadata: { androidVersion: '14' },
      });
      await expect(
        service.enrichPlatformImage(untagged),
      ).resolves.toMatchObject({
        runtimeMetadata: { androidVersion: '14' },
      });
    },
  );
});
