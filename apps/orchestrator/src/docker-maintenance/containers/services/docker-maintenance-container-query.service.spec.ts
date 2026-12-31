import { describe, it, expect, vi } from 'vitest';
import type { DockerContainerAccessPort } from '../../../docker/contracts/docker-container-access.port';
import type { DockerPlatformContainersPort } from '../../../docker/contracts/docker-platform-containers.port';
import type { PlatformContainer } from '../../../docker/docker.types';
import { DockerMaintenanceContainerQueryService } from './docker-maintenance-container-query.service';

const container = (
  patch: Partial<PlatformContainer> = {},
): PlatformContainer => ({
  id: 'container-1',
  shortId: 'container',
  names: ['runtime'],
  image: 'redroid/redroid:14',
  imageId: 'image-1',
  command: '',
  createdAt: '2026-01-01T00:00:00.000Z',
  state: 'running',
  status: 'Up',
  labels: {},
  managed: true,
  orphaned: false,
  kind: 'android',
  applicationId: 'app-1',
  component: 'runtime',
  ports: [],
  networks: ['network-1'],
  ...patch,
});

const ownerOf = (kind: string, ...existing: string[]) => ({
  kind,
  findExistingIds: vi.fn().mockResolvedValue(new Set(existing)),
});

const listing = (...containers: PlatformContainer[]) =>
  ({
    listPlatformContainers: vi.fn().mockResolvedValue(containers),
  }) as unknown as DockerPlatformContainersPort;

/** Takes the containers with these ids for Rebroid's own services. */
const accessWith = (...own: string[]) =>
  ({
    markOwnServices: async (rows: { id: string }[]) =>
      rows.map((row) => ({ ...row, ownService: own.includes(row.id) })),
  }) as unknown as DockerContainerAccessPort;

describe('DockerMaintenanceContainerQueryService', () => {
  it('does not query applications for unmanaged containers', async () => {
    const devices = ownerOf('android');
    const service = new DockerMaintenanceContainerQueryService(
      listing(container({ managed: false, kind: null, applicationId: null })),
      [devices],
      accessWith(),
    );

    await expect(service.listContainers()).resolves.toEqual([
      expect.objectContaining({ orphaned: false }),
    ]);
    expect(devices.findExistingIds).not.toHaveBeenCalled();
  });

  it('never marks a container whose kind has no owner', async () => {
    const devices = ownerOf('android');
    const service = new DockerMaintenanceContainerQueryService(
      listing(
        container({ kind: 'later-kind' }),
        container({ kind: 'platform', applicationId: 'platform' }),
      ),
      [devices],
      accessWith(),
    );

    await expect(service.listContainers()).resolves.toEqual([
      expect.objectContaining({ orphaned: false }),
      expect.objectContaining({ orphaned: false }),
    ]);
    expect(devices.findExistingIds).not.toHaveBeenCalled();
  });

  it('marks the container of details and of a summary, without its kind', async () => {
    const service = new DockerMaintenanceContainerQueryService(
      {
        getPlatformContainerDetails: async () => ({ container: container() }),
        getPlatformContainerSummary: async () => ({
          container: container(),
          startedAt: null,
        }),
      } as unknown as DockerPlatformContainersPort,
      [ownerOf('android')],
      accessWith(),
    );

    for (const answer of [
      await service.getContainer('container-1'),
      await service.getContainerSummary('container-1'),
    ]) {
      expect(answer.container.orphaned).toBe(true);
      expect(answer.container).not.toHaveProperty('kind');
    }
  });
});
