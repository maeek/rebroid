import type { AndroidAppsRuntimeInventoryPort } from '../../../android-apps/contracts/android-apps-runtime-inventory.port';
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

describe('DockerMaintenanceVolumeQueryService', () => {
  it('marks Rebroid volumes whose device no longer exists as orphaned', async () => {
    const volumes = {
      belongsToOtherInstallation,
      listPlatformVolumes: jest
        .fn()
        .mockResolvedValue([
          volume(),
          volume({ name: 'rebroid-data-2', applicationId: 'app-2' }),
          volume({ name: 'scratch', managed: false, applicationId: null }),
        ]),
    } as unknown as DockerPlatformVolumesPort;
    const applications = {
      findExistingIds: jest.fn().mockResolvedValue(new Set(['app-2'])),
    } as unknown as AndroidAppsRuntimeInventoryPort;
    const service = new DockerMaintenanceVolumeQueryService(
      volumes,
      applications,
    );

    await expect(service.listVolumes()).resolves.toEqual([
      expect.objectContaining({ name: 'rebroid-data-1', orphaned: true }),
      expect.objectContaining({ name: 'rebroid-data-2', orphaned: false }),
      expect.objectContaining({ name: 'scratch', orphaned: false }),
    ]);
    expect(applications.findExistingIds).toHaveBeenCalledWith([
      'app-1',
      'app-2',
    ]);
  });

  it("never marks another installation's volumes orphaned", async () => {
    const volumes = {
      belongsToOtherInstallation,
      listPlatformVolumes: jest.fn().mockResolvedValue([
        volume({
          name: 'test-data-1',
          labels: { 'com.rebroid.resource-prefix': 'rebroid-test' },
        }),
        volume({ name: 'unlabelled-data-1', labels: {} }),
      ]),
    } as unknown as DockerPlatformVolumesPort;
    const applications = {
      findExistingIds: jest.fn(),
    } as unknown as AndroidAppsRuntimeInventoryPort;

    await expect(
      new DockerMaintenanceVolumeQueryService(
        volumes,
        applications,
      ).listVolumes(),
    ).resolves.toEqual([
      expect.objectContaining({ name: 'test-data-1', orphaned: false }),
      expect.objectContaining({ name: 'unlabelled-data-1', orphaned: false }),
    ]);
    expect(applications.findExistingIds).not.toHaveBeenCalled();
  });

  it('skips the device lookup when no volume names a device', async () => {
    const volumes = {
      belongsToOtherInstallation,
      listPlatformVolumes: jest
        .fn()
        .mockResolvedValue([volume({ managed: false, applicationId: null })]),
    } as unknown as DockerPlatformVolumesPort;
    const applications = {
      findExistingIds: jest.fn(),
    } as unknown as AndroidAppsRuntimeInventoryPort;

    await new DockerMaintenanceVolumeQueryService(
      volumes,
      applications,
    ).listVolumes();
    expect(applications.findExistingIds).not.toHaveBeenCalled();
  });

  it("marks a volume's details orphaned when its device no longer exists", async () => {
    const volumes = {
      belongsToOtherInstallation,
      getPlatformVolumeDetails: jest.fn().mockResolvedValue({
        volume: volume(),
        inspect: { Name: 'rebroid-data-1' },
        relatedContainers: [],
      }),
    } as unknown as DockerPlatformVolumesPort;
    const applications = {
      findExistingIds: jest.fn().mockResolvedValue(new Set()),
    } as unknown as AndroidAppsRuntimeInventoryPort;

    await expect(
      new DockerMaintenanceVolumeQueryService(volumes, applications).getVolume(
        'rebroid-data-1',
      ),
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
        getPlatformVolumeDetails: jest.fn().mockResolvedValue({
          volume: volume(patch),
          inspect: {},
          relatedContainers: [],
        }),
        removePlatformVolume: jest
          .fn()
          .mockResolvedValue({ id: 'rebroid-data-1', removed: true }),
      };
      const applications = {
        findExistingIds: jest.fn().mockResolvedValue(new Set(existing)),
      } as unknown as AndroidAppsRuntimeInventoryPort;
      const service = new DockerMaintenanceVolumeQueryService(
        volumes as unknown as DockerPlatformVolumesPort,
        applications,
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

    it('removes an unmanaged volume no container mounts', async () => {
      const { volumes, run } = remove({
        managed: false,
        applicationId: null,
      });

      await run();
      expect(volumes.removePlatformVolume).toHaveBeenCalled();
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

    it("refuses a volume that holds an existing device's data", async () => {
      const { volumes, run } = remove({}, ['app-1']);

      await expect(run()).rejects.toThrow(
        'This volume holds data of an existing device.',
      );
      expect(volumes.removePlatformVolume).not.toHaveBeenCalled();
    });

    it('refuses a volume a container mounts, naming it', async () => {
      const { volumes, run } = remove({
        managed: false,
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
