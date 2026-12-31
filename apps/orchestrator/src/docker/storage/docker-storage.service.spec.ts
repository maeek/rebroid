import { describe, it, expect, vi } from 'vitest';
import { fakeEnginePorts } from '@rebroid/engine-adapter/testing';
import {
  ownSurroundings,
  type DockerRebroidIdentityService,
} from '../containers/services/docker-rebroid-identity.service';
import type { DockerPlatformVolumesPort } from '../contracts/docker-platform-volumes.port';
import { DockerStorageService } from './docker-storage.service';

const volume = (name: string, kind: string | null, bytes: number | null) => ({
  name,
  kind,
  size: { bytes },
});

const open = (mounts: unknown[] | null) =>
  new DockerStorageService(
    fakeEnginePorts().ports,
    {
      listPlatformVolumes: () =>
        Promise.resolve([
          volume('profile-1', 'android', 100),
          volume('profile-2', 'android', null),
          volume('home', 'container-workspace', 20),
          volume('rebroid_data', null, 1),
          volume('database', null, 7),
        ]),
    } as unknown as DockerPlatformVolumesPort,
    {
      ownMounts: () => Promise.resolve(mounts),
    } as unknown as DockerRebroidIdentityService,
  );

describe('DockerStorageService', () => {
  const runsInContainer = (inContainer: boolean) =>
    vi.spyOn(ownSurroundings, 'inContainer').mockReturnValue(inContainer);

  it('adds the volumes up by kind, without those of Rebroid itself', async () => {
    runsInContainer(true);
    const storage = await open([
      {
        Type: 'volume',
        Name: 'rebroid_data',
        Source: '/var/lib/docker/volumes/rebroid_data/_data',
        Destination: '/app/data',
      },
      { Type: 'bind', Source: '/srv/backups', Destination: '/app/backups' },
    ]).read();
    expect(storage).toEqual({
      dataRoot: '/var/lib/docker',
      storageDriver: 'overlayfs',
      ownMounts: [
        {
          path: '/app/data',
          hostPath: '/var/lib/docker/volumes/rebroid_data/_data',
          volume: 'rebroid_data',
        },
        { path: '/app/backups', hostPath: '/srv/backups', volume: null },
      ],
      volumes: [
        { kind: 'android', count: 2, bytes: 100, unmeasured: 1 },
        { kind: 'container-workspace', count: 1, bytes: 20, unmeasured: 0 },
        { kind: null, count: 1, bytes: 7, unmeasured: 0 },
      ],
    });
  });

  it('tells a container that the engine does not know from no container', async () => {
    runsInContainer(true);
    await expect(open(null).read()).resolves.toMatchObject({ ownMounts: null });
    runsInContainer(false);
    await expect(open(null).read()).resolves.toMatchObject({ ownMounts: [] });
  });
});
