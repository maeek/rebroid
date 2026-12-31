import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import { shortenTimers } from '../../../../test/shorten-timers';
import type { ConfigService } from '@nestjs/config';
import type { StorageSettings } from '@rebroid/core/contracts/storage';
import { stat, statfs } from 'node:fs/promises';
import type {
  DockerStorage,
  DockerStoragePort,
} from '../docker/contracts/docker-storage.port';
import type { FeatureFlagsService } from '../feature-flags/feature-flags.service';
import { folderSize } from './folder-size';
import { StorageService } from './storage.service';

vi.mock('node:fs/promises', () => ({ stat: vi.fn(), statfs: vi.fn() }));
vi.mock('./folder-size', () => ({ folderSize: vi.fn() }));

const gib = 1024 ** 3;
const paths: Record<string, string> = {
  'app.databasePath': '/app/data/orchestrator.sqlite',
  'app.backups.web.databasePath': '/app/web-data/web.sqlite',
  'app.uploadsDir': '/app/uploads',
  'app.backups.dir': '/app/backups',
  'app.backups.workflowKeyringPath': '/app/workflow-secrets/keyring',
};
const volumeRoot = '/var/lib/docker/volumes';
const engineStorage: DockerStorage = {
  dataRoot: '/var/lib/docker',
  storageDriver: 'overlayfs',
  ownMounts: [
    {
      path: '/app/data',
      hostPath: `${volumeRoot}/rebroid_data/_data`,
      volume: 'rebroid_data',
    },
    { path: '/app/backups', hostPath: '/srv/backups', volume: null },
    { path: '/app', hostPath: '/srv/app', volume: null },
    { path: '/app/up', hostPath: '/srv/other', volume: null },
  ],
  volumes: [{ kind: 'android', count: 2, bytes: 5, unmeasured: 1 }],
};

describe('StorageService', () => {
  let settings: StorageSettings;
  let docker: { inContainer: boolean; read: Mock };
  let installed: boolean;
  const open = (changed: Partial<typeof paths> = {}) =>
    new StorageService(
      {
        getOrThrow: (key: string) => ({ ...paths, ...changed })[key],
      } as unknown as ConfigService,
      { isInstalled: () => installed } as unknown as FeatureFlagsService,
      docker as DockerStoragePort,
      {
        current: () => settings,
        save: (next) => {
          settings = next;
          return Promise.resolve();
        },
        minimumFor: () => gib,
      },
    );
  const placeOf = async (service: StorageService, id: string) =>
    (await service.read()).places.find((place) => place.id === id);

  beforeEach(() => {
    settings = { minimumFreeGb: null };
    installed = true;
    docker = {
      inContainer: true,
      read: vi.fn().mockResolvedValue(engineStorage),
    };
    vi.mocked(folderSize).mockReset().mockResolvedValue(4_096);
    vi.mocked(stat).mockImplementation(((path: string) =>
      Promise.resolve({ dev: path === '/app/backups' ? 2 : 1 })) as never);
    vi.mocked(statfs).mockResolvedValue({
      bavail: 10,
      blocks: 40,
      bsize: gib,
    } as never);
  });

  it('says where each place is on the host, by the closest mount', async () => {
    const { places, disks, engine } = await open().read();
    expect(places).toEqual([
      {
        id: 'data',
        path: '/app/data',
        holder: {
          type: 'volume',
          volume: 'rebroid_data',
          hostPath: `${volumeRoot}/rebroid_data/_data`,
        },
        size: { state: 'measured', bytes: 4_096 },
        diskId: '1',
      },
      expect.objectContaining({
        id: 'web',
        holder: { type: 'folder', hostPath: '/srv/app/web-data' },
      }),
      expect.objectContaining({
        id: 'uploads',
        holder: { type: 'folder', hostPath: '/srv/app/uploads' },
      }),
      expect.objectContaining({
        id: 'backups',
        holder: { type: 'folder', hostPath: '/srv/backups' },
        diskId: '2',
      }),
      expect.objectContaining({ id: 'keys' }),
    ]);
    expect(disks).toEqual([
      {
        id: '1',
        freeBytes: 10 * gib,
        totalBytes: 40 * gib,
        minimumBytes: gib,
      },
      expect.objectContaining({ id: '2' }),
    ]);
    expect(engine).toEqual({
      dataRoot: '/var/lib/docker',
      storageDriver: 'overlayfs',
      volumes: engineStorage.volumes,
    });
  });

  it('warns of a place that only the container holds', async () => {
    docker.read.mockResolvedValue({ ...engineStorage, ownMounts: [] });
    await expect(placeOf(open(), 'data')).resolves.toMatchObject({
      holder: { type: 'container' },
    });
  });

  it('answers without the engine', async () => {
    installed = false;
    const state = await open().read();
    expect(state).toMatchObject({
      engine: null,
      engineUnavailable: 'feature_unsupported',
    });
    expect(state.places[0]).toMatchObject({
      holder: { type: 'unknown' },
      size: { state: 'measured' },
    });

    docker.inContainer = false;
    await expect(placeOf(open(), 'data')).resolves.toMatchObject({
      holder: { type: 'server' },
    });
  });

  it('does not wait for a size that takes long, and has it later', async () => {
    shortenTimers(1_500, 20);
    let finish = (_bytes: number) => undefined as void;
    vi.mocked(folderSize).mockImplementation((path) =>
      path === '/app/uploads'
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : Promise.resolve(1),
    );
    const service = open();
    await expect(placeOf(service, 'uploads')).resolves.toMatchObject({
      size: { state: 'measuring' },
    });
    finish(7);
    await expect(placeOf(service, 'uploads')).resolves.toMatchObject({
      size: { state: 'measured', bytes: 7 },
    });
    // Neither read started it again.
    expect(
      vi
        .mocked(folderSize)
        .mock.calls.filter(([path]) => path === '/app/uploads'),
    ).toHaveLength(1);
  });

  it('says which size could not be read', async () => {
    vi.mocked(folderSize).mockRejectedValue(new Error('EACCES'));
    await expect(placeOf(open(), 'keys')).resolves.toMatchObject({
      size: { state: 'failed' },
    });
  });

  it('counts a folder inside another once, and the same folder once', async () => {
    const service = open({
      'app.backups.dir': '/app/data/backups',
      'app.backups.workflowKeyringPath': '/app/data/keyring',
    });
    const { places } = await service.read();
    expect(places.map(({ id }) => id)).toEqual([
      'data',
      'web',
      'uploads',
      'backups',
    ]);
    expect(folderSize).toHaveBeenCalledWith(
      '/app/data',
      new Set(['/app/data/backups']),
    );
  });

  it('answers with what was saved', async () => {
    await expect(open().update({ minimumFreeGb: 50 })).resolves.toMatchObject({
      settings: { minimumFreeGb: 50 },
    });
  });
});
