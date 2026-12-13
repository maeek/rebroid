import type { AndroidAppsRuntimeInventoryPort } from '../../../android-apps/contracts/android-apps-runtime-inventory.port';
import type { DockerPlatformVolumesPort } from '../../../docker/contracts/docker-platform-volumes.port';
import type { PlatformVolume } from '../../../docker/docker.types';
import { DockerMaintenanceVolumeQueryService } from './docker-maintenance-volume-query.service';

const volume = (patch: Partial<PlatformVolume> = {}): PlatformVolume => ({
  name: 'rebroid-data-1',
  driver: 'local',
  scope: 'local',
  createdAt: null,
  labels: {},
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

describe('DockerMaintenanceVolumeQueryService', () => {
  it('marks Rebroid volumes whose device no longer exists as orphaned', async () => {
    const volumes = {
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

  it('skips the device lookup when no volume names a device', async () => {
    const volumes = {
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
});
