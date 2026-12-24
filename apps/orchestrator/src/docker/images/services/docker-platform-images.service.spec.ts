import type { ConfigService } from '@nestjs/config';
import { DockerErrorClassifier } from '@rebroid/engine-adapter';
import { markEngineUnavailable } from '@rebroid/engine-adapter/contracts';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { createLocalEnginePorts } from '../../hosts/local-engine-ports';
import { DockerPlatformImagesService } from './docker-platform-images.service';
import { DockerImageRuntimeMetadataService } from './docker-image-runtime-metadata.service';

type DockerLikeError = Error & { statusCode?: number; code?: string };

const dockerError = (message: string, options: Partial<DockerLikeError> = {}) =>
  Object.assign(new Error(message), options);

const createService = (removeImage: () => Promise<unknown>) => {
  const engine = Object.assign(new DockerErrorClassifier(), {
    docker: {
      getImage: () => ({
        inspect: async () => ({ Id: 'sha256:image-1', Config: {} }),
        remove: removeImage,
      }),
    },
    read: (operation: () => Promise<unknown>) => operation(),
    mutate: (operation: () => Promise<unknown>) => operation(),
  }) as unknown as DockerEngineService;

  return new DockerPlatformImagesService(
    engine,
    createLocalEnginePorts(
      engine,
      {} as DockerInventoryService,
      {} as ConfigService,
    ),
    {} as DockerImageRuntimeMetadataService,
  );
};

describe('DockerPlatformImagesService', () => {
  it.each([true, false])(
    'enriches only the requested image (listed=%s)',
    async (listed) => {
      const imageInfo = {
        Id: 'sha256:image-1',
        RepoTags: ['example/image:latest'],
        RepoDigests: [],
        Size: 10,
        Created: 1,
        Labels: {},
      };
      const inspect = {
        Id: imageInfo.Id,
        RepoTags: imageInfo.RepoTags,
        RepoDigests: [],
        Size: 10,
        Created: new Date(1000).toISOString(),
        Config: { Labels: {} },
      };
      const otherImage = {
        ...imageInfo,
        Id: 'sha256:image-2',
      };
      const listImages = jest
        .fn()
        .mockResolvedValue(listed ? [otherImage, imageInfo] : [otherImage]);
      const listContainers = jest.fn().mockResolvedValue([]);
      const inspectImage = jest.fn().mockResolvedValue(inspect);
      const engine = {
        docker: {
          listImages,
          listContainers,
          getImage: jest.fn().mockReturnValue({ inspect: inspectImage }),
        },
        read: jest.fn((operation: () => Promise<unknown>) => operation()),
        readForPage: (read: () => Promise<unknown>) => read(),
      };
      const metadata = {
        enrichPlatformImage: jest.fn(async (image: unknown) => image),
      };
      const service = new DockerPlatformImagesService(
        engine as never,
        createLocalEnginePorts(
          engine as never,
          new DockerInventoryService(engine as never),
          {} as never,
        ),
        metadata as never,
      );

      const details = await service.getPlatformImageDetails(
        imageInfo.RepoTags[0],
      );

      expect(details.image.id).toBe(imageInfo.Id);
      expect(listImages).toHaveBeenCalledTimes(1);
      expect(listContainers).toHaveBeenCalledTimes(1);
      expect(inspectImage).toHaveBeenCalledTimes(1);
      expect(metadata.enrichPlatformImage).toHaveBeenCalledTimes(1);
      expect(metadata.enrichPlatformImage).toHaveBeenCalledWith(
        expect.objectContaining({ id: imageInfo.Id }),
        imageInfo.RepoTags[0],
      );
    },
  );

  it('maps missing image removals to a friendly not-found error', async () => {
    const service = createService(
      jest
        .fn()
        .mockRejectedValue(dockerError('No such image', { statusCode: 404 })),
    );

    await expect(
      service.removePlatformImage('missing-image'),
    ).rejects.toMatchObject({
      rejection: 'not_found',
      message: 'This image no longer exists.',
    });
  });

  it('maps image-in-use removal failures to a friendly conflict error', async () => {
    const service = createService(
      jest.fn().mockRejectedValue(
        dockerError(
          'conflict: unable to delete image, image is being used by running container',
          {
            statusCode: 409,
          },
        ),
      ),
    );

    await expect(
      service.removePlatformImage('used-image'),
    ).rejects.toMatchObject({
      rejection: 'conflict',
      message:
        'This image is still used by containers or dependent image tags. Remove those containers first, or force remove the image.',
    });
  });

  it('maps Docker transport failures to a friendly service-unavailable error', async () => {
    const service = createService(
      jest
        .fn()
        .mockRejectedValue(
          dockerError('socket hang up', { code: 'ECONNRESET' }),
        ),
    );

    await expect(service.removePlatformImage('image')).rejects.toMatchObject({
      rejection: 'unavailable',
      message:
        'Docker is not reachable. Check the Docker service and try again.',
    });
  });

  it('says that the engine is unreachable when it is, not that the image is in use', async () => {
    const remove = jest.fn();
    const service = createService(remove);
    const silent = new Error('Operation deadline exceeded.');
    markEngineUnavailable(silent);
    remove.mockRejectedValue(silent);

    await expect(service.removePlatformImage('image')).rejects.toMatchObject({
      rejection: 'unavailable',
      message:
        'Docker is not reachable. Check the Docker service and try again.',
    });
  });
});
