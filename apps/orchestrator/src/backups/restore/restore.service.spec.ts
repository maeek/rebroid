import { ConflictException, Logger } from '@nestjs/common';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  AndroidApplicationLifecycleStage,
  AndroidApplicationStatus,
} from '../../android-apps/contracts/android-application-status';
import type { BackupDevice } from '../../android-apps/contracts/android-apps-backup.port';
import { InstanceAdmissionService } from '../../instance-admission/instance-admission.service';
import type { RestorePreflightReport } from './preflight/restore-preflight-report';
import type { ClaimedRestorePreflight } from './preflight/restore-preflight.service';
import type { RestoreResult } from './restore-files';
import { RestoreService, type RestoreServiceRequest } from './restore.service';

const requestedBy = { userId: 'admin', label: 'Admin' };

const device = (
  id: string,
  status: AndroidApplicationStatus,
): BackupDevice => ({
  id,
  name: `Device ${id}`,
  ownerUserId: 'admin',
  status,
  lifecycleStage:
    status === AndroidApplicationStatus.Running
      ? AndroidApplicationLifecycleStage.Ready
      : AndroidApplicationLifecycleStage.Stopped,
  containerImage: 'redroid/redroid:14',
  persistentVolumes: [],
});

const space = (
  overrides: Partial<RestorePreflightReport['space']> = {},
): RestorePreflightReport['space'] => ({
  stagingBytes: 10,
  backupsFreeBytes: 1_000,
  restoredVolumeBytes: 100,
  currentDeviceDataBytes: 100,
  volumesFreeBytes: 1_000,
  apkBytes: 0,
  uploadsFreeBytes: 1_000,
  preRestoreCopyBytes: 0,
  fitsKeepingCurrentDeviceData: true,
  fitsDiscardingCurrentDeviceData: true,
  ...overrides,
});

class FakePreflights {
  active = false;
  claims: string[] = [];
  released: string[] = [];
  report = { space: space() } as RestorePreflightReport;
  constructor(private readonly stagingDir: string) {}
  async claim(
    id: string,
    check: (report: RestorePreflightReport) => void = () => undefined,
  ): Promise<ClaimedRestorePreflight> {
    if (id !== 'preflight-1' || this.claims.includes(id))
      throw Object.assign(new Error('unavailable'), {
        response: { code: 'restore_preflight_unavailable' },
      });
    check(this.report);
    this.claims.push(id);
    return {
      id,
      fileName: 'rebroid-backup-20261201T100000Z.zip',
      stagingDir: this.stagingDir,
      report: this.report,
    };
  }
  async release(claimed: Pick<ClaimedRestorePreflight, 'stagingDir'>) {
    this.released.push(claimed.stagingDir);
    await rm(claimed.stagingDir, { recursive: true, force: true });
  }
}

class FakeDevices {
  readonly stopped: string[] = [];
  readonly started: string[] = [];
  stopFailures = new Set<string>();
  readonly startFailures = new Map<string, string>();
  constructor(readonly devices: BackupDevice[]) {}
  async listDevices() {
    return this.devices.map((entry) => ({ ...entry }));
  }
  async stopAndWait(id: string, signal: AbortSignal) {
    signal.throwIfAborted();
    if (this.stopFailures.has(id))
      throw new Error(`Device ${id} did not stop.`);
    this.stopped.push(id);
    const entry = this.devices.find((candidate) => candidate.id === id)!;
    entry.status = AndroidApplicationStatus.Stopped;
    entry.lifecycleStage = AndroidApplicationLifecycleStage.Stopped;
  }
  async start(id: string) {
    const failure = this.startFailures.get(id);
    if (failure) throw new ConflictException({ message: failure });
    this.started.push(id);
  }
}

let directory: string;
let backupsDir: string;
let stagingDir: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'rebroid-restore-'));
  backupsDir = join(directory, 'backups');
  stagingDir = join(backupsDir, '.restore/preflights/preflight-1');
  await mkdir(stagingDir, { recursive: true });
  jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  jest.restoreAllMocks();
  await rm(directory, { recursive: true, force: true });
});

function setup(
  options: {
    devices?: BackupDevice[];
    supervisorPid?: number | null;
    activeBackup?: boolean;
    setupEmpty?: boolean;
    signalFails?: boolean;
    drainTimeoutMs?: number;
  } = {},
) {
  const preflights = new FakePreflights(stagingDir);
  const devices = new FakeDevices(
    options.devices ?? [
      device('running-1', AndroidApplicationStatus.Running),
      device('stopped-1', AndroidApplicationStatus.Stopped),
      device('running-2', AndroidApplicationStatus.Running),
    ],
  );
  const admission = new InstanceAdmissionService();
  const signals: number[] = [];
  const service = new RestoreService(
    preflights,
    { active: async () => (options.activeBackup ? ({} as never) : null) },
    devices,
    admission,
    {
      check: async () =>
        options.setupEmpty === false
          ? { empty: false, reasons: ['The instance has 1 device.'] }
          : { empty: true, reasons: [] },
    },
    { directory: backupsDir },
    {
      supervisorPid: () =>
        options.supervisorPid === undefined ? 4242 : options.supervisorPid,
      requestRestart: (pid) => {
        if (options.signalFails) throw new Error('ESRCH');
        signals.push(pid);
      },
    },
    { drainTimeoutMs: options.drainTimeoutMs ?? 1_000 },
  );
  return { service, preflights, devices, admission, signals };
}

const request = (
  overrides: Partial<RestoreServiceRequest> = {},
): RestoreServiceRequest => ({
  preflightId: 'preflight-1',
  keepCurrentDeviceData: true,
  entryPoint: 'console',
  requestedBy,
  ...overrides,
});

async function quiesced(service: RestoreService) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const status = service.status();
    if (status.state !== 'quiescing') return status;
    await delay(5);
  }
  throw new Error('The restore did not finish quiescing.');
}

const markerPath = () => join(backupsDir, 'restore-pending.json');

describe('RestoreService', () => {
  it('stops admitting work, stops running devices, writes the marker and asks the supervisor to restart', async () => {
    const { service, devices, admission, signals } = setup();

    await expect(service.request(request())).resolves.toEqual({
      state: 'quiescing',
    });
    expect(() => admission.assertOpen('device_start')).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({ code: 'restore_in_progress' }),
      }),
    );

    await expect(quiesced(service)).resolves.toEqual({ state: 'restarting' });
    expect(devices.stopped).toEqual(['running-1', 'running-2']);
    expect(signals).toEqual([4242]);
    expect(JSON.parse(await readFile(markerPath(), 'utf8'))).toEqual({
      preflightId: 'preflight-1',
      fileName: 'rebroid-backup-20261201T100000Z.zip',
      keepCurrentDeviceData: true,
      entryPoint: 'console',
      requestedBy,
      requestedAt: expect.any(String),
    });
    expect(admission.state).toBe('closed');
    expect(existsSync(stagingDir)).toBe(true);
    await expect(service.request(request())).rejects.toMatchObject({
      response: { code: 'restore_in_progress' },
    });
  });

  it('waits for admitted work to finish before stopping devices', async () => {
    const { service, devices, admission } = setup();
    let finish!: () => void;
    const admitted = admission.admit(
      'workflow_run',
      () => new Promise<void>((resolve) => (finish = resolve)),
    );

    await service.request(request());
    await delay(20);

    expect(service.status()).toEqual({ state: 'quiescing' });
    expect(devices.stopped).toEqual([]);
    expect(existsSync(markerPath())).toBe(false);

    finish();
    await admitted;
    await expect(quiesced(service)).resolves.toEqual({ state: 'restarting' });
    expect(devices.stopped).toEqual(['running-1', 'running-2']);
  });

  it('abandons the restore and names the work that did not finish in time, so the admin can cancel it', async () => {
    const { service, devices, admission, preflights, signals } = setup({
      drainTimeoutMs: 20,
    });
    let finish!: () => void;
    admission.track(
      'workflow_run',
      'workflow run run-1 (Open settings)',
      new Promise<void>((resolve) => (finish = resolve)),
    );

    await service.request(request());

    await expect(quiesced(service)).resolves.toEqual({
      state: 'idle',
      blockedBy: {
        deviceId: null,
        name: null,
        message:
          'Work already running did not finish in time: workflow run run-1 (Open settings). Cancel it or wait for it to finish, then restore again.',
      },
    });
    expect(admission.state).toBe('open');
    expect(devices.stopped).toEqual([]);
    expect(existsSync(markerPath())).toBe(false);
    expect(signals).toEqual([]);
    expect(preflights.released).toEqual([stagingDir]);
    finish();
  });

  it('abandons the restore when a device does not stop: admission reopens, no marker, and the blocking device is reported', async () => {
    const { service, devices, admission, preflights, signals } = setup();
    devices.stopFailures.add('running-2');

    await service.request(request());

    await expect(quiesced(service)).resolves.toEqual({
      state: 'idle',
      blockedBy: {
        deviceId: 'running-2',
        name: 'Device running-2',
        message: 'Device running-2 did not stop.',
      },
    });
    expect(admission.state).toBe('open');
    expect(existsSync(markerPath())).toBe(false);
    expect(signals).toEqual([]);
    expect(devices.started).toEqual(['running-1']);
    expect(preflights.released).toEqual([stagingDir]);
    expect(existsSync(stagingDir)).toBe(false);
  });

  it('reports the stopped devices an abandoned restore could not start again', async () => {
    const { service, devices } = setup();
    devices.stopFailures.add('running-2');
    devices.startFailures.set('running-1', 'Open device limit reached (1/1).');

    await service.request(request());

    await expect(quiesced(service)).resolves.toEqual({
      state: 'idle',
      blockedBy: {
        deviceId: 'running-2',
        name: 'Device running-2',
        message: 'Device running-2 did not stop.',
        devicesNotRestarted: [
          {
            deviceId: 'running-1',
            name: 'Device running-1',
            message: 'Open device limit reached (1/1).',
          },
        ],
      },
    });
    expect(devices.started).toEqual([]);
  });

  it('abandons the restore when the supervisor cannot be signalled', async () => {
    const { service, admission } = setup({ signalFails: true });

    await service.request(request());

    await expect(quiesced(service)).resolves.toMatchObject({
      state: 'idle',
      blockedBy: { deviceId: null },
    });
    expect(admission.state).toBe('open');
    expect(existsSync(markerPath())).toBe(false);
  });

  it('refuses without a supervisor and keeps the preflight usable', async () => {
    const { service, preflights, admission } = setup({ supervisorPid: null });

    await expect(service.request(request())).rejects.toMatchObject({
      response: { code: 'restore_requires_supervisor' },
    });
    expect(preflights.claims).toEqual([]);
    expect(admission.state).toBe('open');
  });

  it('refuses a preflight that is unknown or used', async () => {
    const { service, admission } = setup();

    await expect(
      service.request(request({ preflightId: 'other' })),
    ).rejects.toMatchObject({
      response: { code: 'restore_preflight_unavailable' },
    });
    expect(admission.state).toBe('open');
  });

  it('refuses while a backup is running', async () => {
    const { service, preflights } = setup({ activeBackup: true });

    await expect(service.request(request())).rejects.toMatchObject({
      response: { code: 'backup_in_progress' },
    });
    expect(preflights.claims).toEqual([]);
  });

  it('refuses a setup-screen restore once the instance holds state', async () => {
    const { service, preflights } = setup({ setupEmpty: false });

    await expect(
      service.request(request({ entryPoint: 'setup' })),
    ).rejects.toMatchObject({
      response: { code: 'backup_setup_ineligible' },
    });
    expect(preflights.claims).toEqual([]);
    await expect(
      service.request(request({ entryPoint: 'console' })),
    ).resolves.toEqual({ state: 'quiescing' });
    await quiesced(service);
  });

  it('refuses device data that will not fit, keeping the preflight usable', async () => {
    const { service, preflights } = setup();
    preflights.report = {
      space: space({ fitsKeepingCurrentDeviceData: false }),
    } as RestorePreflightReport;

    await expect(service.request(request())).rejects.toMatchObject({
      status: 507,
      response: { code: 'insufficient_space' },
    });
    expect(preflights.claims).toEqual([]);
    await expect(
      service.request(request({ keepCurrentDeviceData: false })),
    ).resolves.toEqual({ state: 'quiescing' });
    await quiesced(service);
  });

  it('reports a running preflight as the restore state', () => {
    const { service, preflights } = setup();
    expect(service.status()).toEqual({ state: 'idle' });
    preflights.active = true;
    expect(service.status()).toEqual({ state: 'preflight' });
  });

  it('reads and dismisses the last restore result', async () => {
    const { service } = setup();
    await expect(service.result()).rejects.toMatchObject({ status: 404 });
    const result = {
      id: 'restore-1',
      status: 'succeeded',
      entryPoint: 'console',
      requestedBy,
      startedAt: '2026-12-13T10:00:00.000Z',
      completedAt: '2026-12-13T10:01:00.000Z',
      backup: {
        fileName: 'rebroid-backup-20261201T100000Z.zip',
        createdAt: '2026-12-01T10:00:00.000Z',
        rebroidVersion: 'v0.8.0',
      },
      preRestoreFolder: 'pre-restore-20261213T100000Z',
      preRestoreVolumes: [],
      deviceDataRollbackAvailable: true,
      warnings: {
        apiTokens: 1,
        skippedDevices: [],
        imagesToRebuild: [],
        reattachDevices: [],
        egressRoutes: [],
        untrackedVolumes: [],
      },
    } satisfies RestoreResult;
    await writeFile(
      join(backupsDir, 'restore-result.json'),
      JSON.stringify(result),
    );

    await expect(service.result()).resolves.toEqual(result);
    const dismissed = await service.dismissResult();

    expect(dismissed).toEqual({ ...result, dismissedAt: expect.any(String) });
    await expect(service.result()).resolves.toEqual(dismissed);
  });

  it('reads a result written before egress routes were reported as having none', async () => {
    const { service } = setup();
    await writeFile(
      join(backupsDir, 'restore-result.json'),
      JSON.stringify({
        id: 'restore-1',
        status: 'succeeded',
        warnings: {
          apiTokens: 0,
          skippedDevices: [],
          imagesToRebuild: [],
          reattachDevices: [],
          untrackedVolumes: [],
        },
      }),
    );

    await expect(service.result()).resolves.toMatchObject({
      warnings: { egressRoutes: [] },
    });
  });
});
