import type { ConfigService } from '@nestjs/config';
import type { StorageSettings } from '@rebroid/core/contracts/storage';
import { stat, statfs } from 'node:fs/promises';
import { publicFailureMessage } from '../common/errors/public-failure-message';
import type { HealthContribution } from '../health/contracts/health-contribution';
import { HostDiskHealthContribution } from './host-disk-health.contribution';
import { HostDiskService } from './host-disk.service';

jest.mock('node:fs/promises', () => ({ stat: jest.fn(), statfs: jest.fn() }));

const gib = 1024 ** 3;
const data = '/app/data';
const engine = '/var/lib/docker';

/** Free and total GiB of each visible directory; the rest cannot be read. */
let disks: Record<string, { free: number; total: number }>;
/** The device each directory is on. */
let devices: Record<string, number>;

const missing = (path: unknown) =>
  Promise.reject(new Error(`ENOENT: ${String(path)}`));

beforeEach(() => {
  jest.useFakeTimers();
  disks = { [data]: { free: 100, total: 500 } };
  devices = {};
  jest.mocked(statfs).mockReset();
  jest.mocked(statfs).mockImplementation(((path: string) => {
    const disk = disks[path];
    if (!disk) return missing(path);
    return Promise.resolve({
      bsize: 4096,
      bavail: (disk.free * gib) / 4096,
      blocks: (disk.total * gib) / 4096,
    });
  }) as never);
  jest
    .mocked(stat)
    .mockImplementation(((path: string) =>
      path in devices
        ? Promise.resolve({ dev: devices[path] })
        : missing(path)) as never);
});
afterEach(() => jest.useRealTimers());

/** Saves as the settings file does: whoever follows it is told. */
const settingsFile = () => {
  let changed: (settings: StorageSettings | undefined) => void;
  return {
    subscribeStorageSettings: (
      listener: (settings: StorageSettings | undefined) => void,
    ) => {
      changed = listener;
      listener(undefined);
      return Promise.resolve(() => undefined);
    },
    updateStorageSettings: (settings: StorageSettings) => {
      changed(settings);
      return Promise.resolve();
    },
  };
};

const open = (minimumFreeGb: number | null = null) => {
  const settings: Record<string, unknown> = {
    'app.databasePath': `${data}/orchestrator.sqlite`,
    'app.hostDisk.minimumFreeGb': minimumFreeGb,
  };
  const read = (key: string) => settings[key];
  const service = new HostDiskService(
    { get: read, getOrThrow: read } as unknown as ConfigService,
    settingsFile(),
  );
  void service.onModuleInit();
  return service;
};

describe('HostDiskService', () => {
  it('refuses new work below the minimum with the numbers, also where a run or a task stores them', async () => {
    disks[data] = { free: 9.5, total: 500 };
    const refusal = await open()
      .assertRoom()
      .catch((error: unknown) => error);

    expect(refusal).toMatchObject({
      status: 507,
      response: { code: 'host_disk_low', freeGb: 9.5, minimumGb: 10 },
    });
    expect(publicFailureMessage(refusal)).toBe(
      'The server has 9.5 GB of free disk space, and new work needs at least 10 GB.',
    );
  });

  it('admits it from the minimum up', async () => {
    disks[data] = { free: 10, total: 500 };
    await expect(open().assertRoom()).resolves.toBeUndefined();
  });

  it('goes by the disk closest to its minimum when the engine has its own', async () => {
    disks[engine] = { free: 4, total: 100 };
    await expect(open().assertRoom()).rejects.toMatchObject({ status: 507 });

    disks[engine] = { free: 90, total: 1_000 };
    disks[data] = { free: 1, total: 100 };
    await expect(open().assertRoom()).rejects.toMatchObject({
      response: { freeGb: 1, minimumGb: 5 },
    });
  });

  it('refuses nothing when no figure can be read', async () => {
    disks = {};
    const disk = open();
    await expect(disk.assertRoom()).resolves.toBeUndefined();
    await expect(disk.read()).resolves.toBeNull();
  });

  it('takes the number of the deployment, and 0 turns it off without measuring', async () => {
    await expect(open(200).assertRoom()).rejects.toMatchObject({
      response: { minimumGb: 200 },
    });
    jest.mocked(statfs).mockClear();
    disks[data] = { free: 0, total: 500 };
    await expect(open(0).assertRoom()).resolves.toBeUndefined();
    expect(statfs).not.toHaveBeenCalled();
  });

  it('goes by what an administrator saved from then on', async () => {
    const disk = open(0);
    await disk.save({ minimumFreeGb: 200 });
    expect(disk.current()).toEqual({ minimumFreeGb: 200 });
    await expect(disk.assertRoom()).rejects.toMatchObject({
      response: { minimumGb: 200 },
    });

    await disk.save({ minimumFreeGb: null });
    await expect(disk.assertRoom()).resolves.toBeUndefined();
    expect(disk.minimumFor(100 * gib)).toBe(5 * gib);
  });

  it('refuses work that writes elsewhere only when that is the same disk', async () => {
    disks[data] = { free: 1, total: 500 };
    devices = { [data]: 1, '/app/backups': 1, '/mnt/nas': 2 };
    const disk = open();
    await expect(
      disk.assertRoom({ writesTo: '/app/backups' }),
    ).rejects.toMatchObject({ status: 507 });
    await expect(
      disk.assertRoom({ writesTo: '/mnt/nas' }),
    ).resolves.toBeUndefined();
    await expect(
      disk.assertRoom({ writesTo: '/not/there' }),
    ).resolves.toBeUndefined();
  });

  it('measures again after a few seconds, not for every request', async () => {
    const disk = open();
    await Promise.all([disk.assertRoom(), disk.assertRoom()]);
    const once = jest.mocked(statfs).mock.calls.length;
    disks[data] = { free: 1, total: 500 };
    await disk.assertRoom();
    expect(statfs).toHaveBeenCalledTimes(once);

    jest.advanceTimersByTime(5_000);
    await expect(disk.assertRoom()).rejects.toMatchObject({ status: 507 });
  });
});

describe('HostDiskHealthContribution', () => {
  const contribute = (disk = open()) => {
    const registered: HealthContribution[] = [];
    const contribution = new HostDiskHealthContribution(
      {
        register: (entry) => {
          registered.push(entry);
          return () => registered.splice(0);
        },
      },
      disk,
    );
    contribution.onModuleInit();
    return registered;
  };
  const health = async () => {
    const [{ probe }] = contribute();
    return (await probe({} as never))['host-disk'];
  };

  it('reports the disk whichever features are on, with the figures', async () => {
    expect(contribute()[0]).not.toHaveProperty('features');
    await expect(health()).resolves.toMatchObject({
      ok: true,
      status: 'healthy',
      details: { level: 'ok', freeBytes: 100 * gib, minimumBytes: 10 * gib },
    });

    disks[data] = { free: 15, total: 500 };
    await expect(health()).resolves.toMatchObject({
      ok: false,
      status: 'unhealthy',
      details: { level: 'low' },
      message: 'The server has 15 GB of free disk space. The minimum is 10 GB.',
    });

    disks[data] = { free: 5, total: 500 };
    await expect(health()).resolves.toMatchObject({
      ok: false,
      details: { level: 'short' },
      message:
        'The server has 5 GB of free disk space. The minimum is 10 GB. New work that fills the disk is refused.',
    });
  });

  it('says so when the disk cannot be read, and is left out when the minimum is off', async () => {
    disks = {};
    await expect(health()).resolves.toMatchObject({ status: 'disabled' });
    await expect(contribute(open(0))[0].probe({} as never)).resolves.toEqual(
      {},
    );
  });
});
