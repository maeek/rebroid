import { describe, it, expect, vi } from 'vitest';
import type { DockerContainerAccessPort } from '../../../docker/contracts/docker-container-access.port';
import type { AndroidAppsImageReferencesPort } from '../../../android-apps/contracts/android-apps-image-references.port';
import type { DockerPlatformImagesPort } from '../../../docker/contracts/docker-platform-images.port';
import type { PlatformImage } from '../../../docker/docker.types';
import { DockerMaintenanceImageQueryService } from './docker-maintenance-image-query.service';

const image = (patch: Partial<PlatformImage> = {}): PlatformImage => ({
  id: 'sha256:runtime',
  shortId: 'runtime',
  repoTags: ['redroid/redroid:14.0.0-latest'],
  repoDigests: [],
  sizeBytes: 1,
  sharedSizeBytes: 0,
  virtualSizeBytes: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  labels: {},
  managed: false,
  containers: 0,
  runtimeMetadata: null,
  runtimeMetadataSource: null,
  ...patch,
});

const references: AndroidAppsImageReferencesPort = {
  listContainerImageReferences: vi.fn().mockResolvedValue([
    {
      id: 'app-1',
      name: 'Signal',
      containerImage: 'docker.io/redroid/redroid:14.0.0-latest',
    },
    { id: 'app-2', name: 'Pixel', containerImage: 'ghcr.io/owner/other:1' },
  ]),
};

/** Takes the containers with these ids for Rebroid's own services. */
const accessWith = (...own: string[]) =>
  ({
    markOwnServices: async (rows: { id: string }[]) =>
      rows.map((row) => ({ ...row, ownService: own.includes(row.id) })),
  }) as unknown as DockerContainerAccessPort;

describe('DockerMaintenanceImageQueryService', () => {
  it('lists the devices configured to run each image, even without a container', async () => {
    const images = {
      listPlatformImages: vi
        .fn()
        .mockResolvedValue([
          image(),
          image({ id: 'sha256:scratch', repoTags: ['scratch:1'] }),
        ]),
    } as unknown as DockerPlatformImagesPort;
    const service = new DockerMaintenanceImageQueryService(
      images,
      references,
      accessWith(),
    );

    const [runtime, scratch] = await service.listImages();

    expect(runtime).toMatchObject({
      containers: 0,
      managed: true,
      applications: [{ id: 'app-1', name: 'Signal' }],
    });
    expect(runtime.applications[0]).not.toHaveProperty('containerImage');
    expect(scratch).toMatchObject({ managed: false, applications: [] });
  });

  it('adds the devices to the image details', async () => {
    const images = {
      getPlatformImageDetails: vi.fn().mockResolvedValue({
        image: image(),
        inspect: {},
        relatedContainers: [{ id: 'web' }, { id: 'firewall' }],
      }),
    } as unknown as DockerPlatformImagesPort;
    const service = new DockerMaintenanceImageQueryService(
      images,
      references,
      accessWith('firewall'),
    );

    const details = await service.getImage('sha256:runtime');

    expect(details.image.applications).toEqual([
      { id: 'app-1', name: 'Signal' },
    ]);
    expect(details.relatedContainers).toEqual([
      { id: 'web', ownService: false },
      { id: 'firewall', ownService: true },
    ]);
  });
});
