import { describe, it, expect, vi } from 'vitest';
import { markEngineUnavailable } from '../../../common/errors/engine-unavailable';
import type { RuntimeErrorClassifierPort } from '../../../device-runtime/contracts/runtime-error-classifier.port';
import type { DockerImageRuntimeMetadataPort } from '../../../docker/contracts/docker-image-runtime-metadata.port';
import type { DockerImageRuntimePort } from '../../../docker/contracts/docker-image-runtime.port';
import { AndroidRuntimeImageResolverService } from './android-runtime-image-resolver.service';

describe('AndroidRuntimeImageResolverService', () => {
  const inspectImage = vi.fn();
  const resolveForReference = vi.fn();
  const resolver = new AndroidRuntimeImageResolverService(
    {
      isNotFound: (error: { statusCode?: number }) => error.statusCode === 404,
    } as unknown as RuntimeErrorClassifierPort,
    { inspectImage } as unknown as DockerImageRuntimePort,
    { resolveForReference } as unknown as DockerImageRuntimeMetadataPort,
    {
      getSettings: async () => ({
        defaultContainerImage: 'redroid/android:14',
        dockerImageRegistry: 'registry.example.com',
      }),
    } as never,
    { readForPage: (read: () => Promise<unknown>) => read() } as never,
  );
  const image = 'redroid/redroid:14.0.0-latest';

  it('checks Play support for the same registry-qualified image used during creation', async () => {
    const includesGooglePlay = vi
      .spyOn(resolver, 'includesGooglePlay')
      .mockResolvedValueOnce(true);
    await expect(resolver.defaultImagePlayServices()).resolves.toEqual({
      image: 'redroid/android:14',
      includesGooglePlay: true,
    });
    expect(includesGooglePlay).toHaveBeenCalledWith(
      'registry.example.com/redroid/android:14',
    );
    includesGooglePlay.mockRestore();
  });

  it.each([
    ['name', 'none', {}, null],
    ['labels', 'none', {}, null],
    ['labels', 'gapps', { 'com.rebroid.gms.mode': 'gapps' }, true],
    ['stored', 'microg', {}, false],
    ['stored', 'gapps', {}, true],
  ])(
    'checks explicit Play metadata for one image with source %s and mode %s',
    async (source, gmsMode, labels, expected) => {
      inspectImage.mockResolvedValueOnce({
        Id: 'image-id',
        Config: { Labels: labels },
      });
      resolveForReference.mockResolvedValueOnce({
        source,
        metadata: { gmsMode },
      });
      await expect(resolver.includesGooglePlay(image)).resolves.toBe(expected);
      expect(resolveForReference).toHaveBeenLastCalledWith(image, {
        imageId: 'image-id',
        labels,
      });
    },
  );

  it('returns unknown Play capability for a default image that is not local', async () => {
    inspectImage.mockRejectedValueOnce({ statusCode: 404 });
    await expect(resolver.includesGooglePlay(image)).resolves.toBeNull();
  });

  it('reports a missing engine socket as a service outage without exposing the socket path', async () => {
    const error = new Error('connect ENOENT /private/engine.sock');
    markEngineUnavailable(error);
    inspectImage.mockRejectedValueOnce(error);
    await expect(resolver.resolveKind(image)).rejects.toMatchObject({
      status: 503,
      response: {
        code: 'container_engine_unavailable',
        message: 'The container engine is unavailable.',
      },
      cause: error,
    });
  });

  it('still infers the runtime of an image that has not been pulled', async () => {
    inspectImage.mockRejectedValueOnce({ statusCode: 404 });
    await expect(resolver.resolveKind(image)).resolves.toBe('redroid');
  });
});
