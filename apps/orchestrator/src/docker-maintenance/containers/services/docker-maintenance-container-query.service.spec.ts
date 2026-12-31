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
  it('marks managed containers without an application as orphaned', async () => {
    const devices = ownerOf('android', 'app-2');
    const service = new DockerMaintenanceContainerQueryService(
      listing(
        container(),
        container({ id: 'container-2', applicationId: 'app-2' }),
      ),
      [devices],
      accessWith(),
    );

    await expect(service.listContainers()).resolves.toEqual([
      expect.objectContaining({ id: 'container-1', orphaned: true }),
      expect.objectContaining({ id: 'container-2', orphaned: false }),
    ]);
    expect(devices.findExistingIds).toHaveBeenCalledWith(['app-1', 'app-2']);
  });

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

  it('asks the owner of each kind once, only about its own machines', async () => {
    const devices = ownerOf('android', 'app-1');
    const workspaces = ownerOf('container-workspace', 'app-2');
    const service = new DockerMaintenanceContainerQueryService(
      listing(
        container({ id: 'device' }),
        container({ id: 'device-helper' }),
        container({ id: 'gone-device', applicationId: 'app-2' }),
        container({
          id: 'workspace',
          kind: 'container-workspace',
          applicationId: 'app-2',
        }),
        container({
          id: 'gone-workspace',
          kind: 'container-workspace',
          applicationId: 'app-1',
        }),
      ),
      [devices, workspaces],
      accessWith(),
    );

    const rows = await service.listContainers();

    expect(rows.filter(({ orphaned }) => orphaned).map(({ id }) => id)).toEqual(
      ['gone-device', 'gone-workspace'],
    );
    expect(devices.findExistingIds.mock.calls).toEqual([[['app-1', 'app-2']]]);
    expect(workspaces.findExistingIds.mock.calls).toEqual([
      [['app-2', 'app-1']],
    ]);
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

  it('passes on a failed lookup', async () => {
    const service = new DockerMaintenanceContainerQueryService(
      listing(container()),
      [
        {
          kind: 'android',
          findExistingIds: () => Promise.reject(new Error('database is gone')),
        },
      ],
      accessWith(),
    );

    await expect(service.listContainers()).rejects.toThrow('database is gone');
  });

  it('marks what belongs to Rebroid itself', async () => {
    const service = new DockerMaintenanceContainerQueryService(
      listing(
        container({ id: 'web', kind: null, applicationId: null }),
        container({ id: 'firewall', kind: null, applicationId: null }),
      ),
      [],
      accessWith('firewall'),
    );

    await expect(service.listContainers()).resolves.toMatchObject([
      { id: 'web', ownService: false },
      { id: 'firewall', ownService: true },
    ]);
  });
});
