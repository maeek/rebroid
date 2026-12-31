import { describe, it, expect, vi } from 'vitest';
import type { DockerContainerAccessPort } from '../../../docker/contracts/docker-container-access.port';
import type { DockerPlatformVolumesPort } from '../../../docker/contracts/docker-platform-volumes.port';
import type { PlatformVolume } from '../../../docker/docker.types';
import { DockerMaintenanceVolumeQueryService } from './docker-maintenance-volume-query.service';

const volume = (patch: Partial<PlatformVolume> = {}): PlatformVolume => ({
  name: 'rebroid-data-1',
  driver: 'local',
  scope: 'local',
  createdAt: null,
  labels: { 'com.rebroid.resource-prefix': 'rebroid' },
  managed: true,
  kind: 'android',
  applicationId: 'app-1',
  profile: null,
  orphaned: false,
  containers: [],
  size: {
    volumeName: 'rebroid-data-1',
    bytes: null,
    measuredAt: null,
    state: 'unknown',
    failure: null,
  },
  ...patch,
});

/** This installation's resource prefix is `rebroid`. */
const belongsToOtherInstallation = (
  volume: Pick<PlatformVolume, 'managed' | 'labels'>,
) =>
  volume.managed && volume.labels['com.rebroid.resource-prefix'] !== 'rebroid';

const ownerOf = (kind: string, ...existing: string[]) => ({
  kind,
  findExistingIds: vi.fn().mockResolvedValue(new Set(existing)),
});

/** Takes the containers with these ids for Rebroid's own services. */
const accessWith = (...own: string[]) =>
  ({
    markOwnServices: async (rows: { id: string }[]) =>
      rows.map((row) => ({ ...row, ownService: own.includes(row.id) })),
  }) as unknown as DockerContainerAccessPort;

describe('DockerMaintenanceVolumeQueryService', () => {
  it("never marks another installation's volumes orphaned", async () => {
    const volumes = {
      belongsToOtherInstallation,
      listPlatformVolumes: vi.fn().mockResolvedValue([
        volume({
          name: 'test-data-1',
          labels: { 'com.rebroid.resource-prefix': 'rebroid-test' },
        }),
        volume({ name: 'unlabelled-data-1', labels: {} }),
      ]),
    } as unknown as DockerPlatformVolumesPort;
    const devices = ownerOf('android');

    await expect(
      new DockerMaintenanceVolumeQueryService(
        volumes,
        [devices],
        accessWith(),
      ).listVolumes(),
    ).resolves.toEqual([
      expect.objectContaining({ name: 'test-data-1', orphaned: false }),
      expect.objectContaining({ name: 'unlabelled-data-1', orphaned: false }),
    ]);
    expect(devices.findExistingIds).not.toHaveBeenCalled();
  });

  it('skips the device lookup when no volume names a device', async () => {
    const volumes = {
      belongsToOtherInstallation,
      listPlatformVolumes: vi
        .fn()
        .mockResolvedValue([
          volume({ managed: false, kind: null, applicationId: null }),
        ]),
    } as unknown as DockerPlatformVolumesPort;
    const devices = ownerOf('android');

    await new DockerMaintenanceVolumeQueryService(
      volumes,
      [devices],
      accessWith(),
    ).listVolumes();
    expect(devices.findExistingIds).not.toHaveBeenCalled();
  });

  it("marks a volume's details orphaned when its device no longer exists", async () => {
    const volumes = {
      belongsToOtherInstallation,
      getPlatformVolumeDetails: vi.fn().mockResolvedValue({
        volume: volume(),
        inspect: { Name: 'rebroid-data-1' },
        relatedContainers: [],
      }),
    } as unknown as DockerPlatformVolumesPort;
    const devices = ownerOf('android');

    await expect(
      new DockerMaintenanceVolumeQueryService(
        volumes,
        [devices],
        accessWith(),
      ).getVolume('rebroid-data-1'),
    ).resolves.toEqual({
      volume: expect.objectContaining({ orphaned: true }),
      inspect: { Name: 'rebroid-data-1' },
      relatedContainers: [],
    });
  });

  describe('removeVolume', () => {
    const remove = (
      patch: Partial<PlatformVolume>,
      existing: string[] = [],
    ) => {
      const volumes = {
        belongsToOtherInstallation,
        getPlatformVolumeDetails: vi.fn().mockResolvedValue({
          volume: volume(patch),
          inspect: {},
          relatedContainers: [],
        }),
        removePlatformVolume: vi
          .fn()
          .mockResolvedValue({ id: 'rebroid-data-1', removed: true }),
      };
      const devices = ownerOf('android', ...existing);
      const service = new DockerMaintenanceVolumeQueryService(
        volumes as unknown as DockerPlatformVolumesPort,
        [devices],
        accessWith(),
      );
      return { volumes, run: () => service.removeVolume('rebroid-data-1') };
    };

    it('removes a volume whose device was removed', async () => {
      const { volumes, run } = remove({});

      await expect(run()).resolves.toEqual({
        id: 'rebroid-data-1',
        removed: true,
      });
      expect(volumes.removePlatformVolume).toHaveBeenCalledWith(
        'rebroid-data-1',
      );
    });

    it.each([
      ['another prefix', { 'com.rebroid.resource-prefix': 'rebroid-test' }],
      ['no prefix', {}],
    ])(
      'refuses a Rebroid volume with %s, even when its device is unknown here',
      async (_case, labels: Record<string, string>) => {
        const { volumes, run } = remove({ labels });

        await expect(run()).rejects.toThrow(
          'This volume belongs to another Rebroid installation',
        );
        expect(volumes.removePlatformVolume).not.toHaveBeenCalled();
      },
    );

    it('refuses a volume of a kind nobody here knows', async () => {
      const { volumes, run } = remove({ kind: 'later-kind' });

      await expect(run()).rejects.toThrow(
        'This volume holds data of an existing machine.',
      );
      expect(volumes.removePlatformVolume).not.toHaveBeenCalled();
    });

    it("refuses a volume that holds an existing device's data", async () => {
      const { volumes, run } = remove({}, ['app-1']);

      await expect(run()).rejects.toThrow(
        'This volume holds data of an existing machine.',
      );
      expect(volumes.removePlatformVolume).not.toHaveBeenCalled();
    });

    it('refuses a volume a container mounts, naming it', async () => {
      const { volumes, run } = remove({
        managed: false,
        kind: null,
        applicationId: null,
        containers: [{ id: 'c1', name: 'immich' }],
      });

      await expect(run()).rejects.toThrow(
        'Containers still mount this volume: immich.',
      );
      expect(volumes.removePlatformVolume).not.toHaveBeenCalled();
    });
  });
});
