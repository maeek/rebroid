import { describe, it, expect } from 'vitest';
import { DEFAULT_BACKUP_OPTIONS } from '../../archive/backup-options';
import type { BackupManifest } from '../../archive/manifest';
import type { RestoreStagingResult } from '../restore-stager.port';
import {
  buildRestorePreflightReport,
  type RestorePreflightCurrentState,
} from './restore-preflight-report';

const manifest: BackupManifest = {
  formatVersion: 1,
  rebroidVersion: 'v0.8.0',
  createdAt: '2026-12-01T10:00:00.000Z',
  web: { schemaVersion: 7 },
  orchestrator: { migrations: [] },
  options: DEFAULT_BACKUP_OPTIONS,
  secrets: {
    entry: 'secrets.sealed',
    contents: [],
    kdf: { name: 'scrypt', N: 1024, r: 8, p: 1, salt: 'c2FsdA==' },
    cipher: 'aes-256-gcm',
  },
  entries: [],
  encrypted: false,
  buildFiles: [],
  apks: [
    { sha256: 'a'.repeat(64), entry: 'apks/a.apk', sizeBytes: 300 },
    { sha256: 'b'.repeat(64), entry: 'apks/b.apk', sizeBytes: 200 },
  ],
  volumes: [],
  skippedDevices: [],
} as unknown as BackupManifest;

const staging = {
  stagingDir: '/staging',
  manifest,
  web: {
    schemaVersionBefore: 7,
    schemaVersionAfter: 7,
    apiTokenCount: 0,
    userCount: 1,
  },
  orchestrator: {
    appliedMigrations: [],
    devices: [],
    externalDevices: [],
    workspaces: [],
    counts: {
      workflows: 2,
      virtualMachineHosts: 1,
      containerTemplates: 3,
      remoteDesktops: 0,
    },
    interruptedRuns: 0,
    egressRoutes: [],
    agentHosts: [],
  },
  stagedChecksums: {},
} satisfies RestoreStagingResult;

const current: RestorePreflightCurrentState = {
  machines: [],
  externalDevices: [],
  collidingVolumes: [],
  volumeNames: new Set(),
  backupsFreeBytes: 1_000,
  volumesFreeBytes: 1_000_000,
  uploadsFreeBytes: 1_000,
  replacedState: {
    preRestoreCopyBytes: 600,
    uploadsShareBackupsFilesystem: false,
  },
};

const space = (state: Partial<RestorePreflightCurrentState>) =>
  buildRestorePreflightReport('backup.zip', staging, { ...current, ...state })
    .space;

describe('buildRestorePreflightReport space', () => {
  it('reports the APKs and the copied current state next to the device data', () => {
    expect(space({})).toMatchObject({
      uploadBytes: 500,
      uploadsFreeBytes: 1_000,
      preRestoreCopyBytes: 600,
      fitsKeepingCurrentDeviceData: true,
      fitsDiscardingCurrentDeviceData: true,
    });
  });

  it('does not fit when the APKs and the copied state share a filesystem without room for both', () => {
    expect(
      space({
        replacedState: {
          preRestoreCopyBytes: 600,
          uploadsShareBackupsFilesystem: true,
        },
      }),
    ).toMatchObject({
      fitsKeepingCurrentDeviceData: false,
      fitsDiscardingCurrentDeviceData: false,
    });
  });

  it('does not fit when the uploads directory has no room for the APKs', () => {
    expect(space({ uploadsFreeBytes: 499 })).toMatchObject({
      fitsKeepingCurrentDeviceData: false,
      fitsDiscardingCurrentDeviceData: false,
    });
  });

  it('does not fit when the backups directory has no room for the copied state', () => {
    expect(space({ backupsFreeBytes: 599 })).toMatchObject({
      fitsDiscardingCurrentDeviceData: false,
    });
  });

  it('leaves the copied state unknown when it could not be measured', () => {
    expect(space({ replacedState: null })).toMatchObject({
      preRestoreCopyBytes: null,
      fitsDiscardingCurrentDeviceData: true,
    });
  });
});

describe('buildRestorePreflightReport warnings', () => {
  it('names the routed devices with their gateway container, and the agent hosts', () => {
    const report = buildRestorePreflightReport(
      'backup.zip',
      {
        ...staging,
        orchestrator: {
          ...staging.orchestrator,
          egressRoutes: [
            {
              id: 'device-signal',
              name: 'Signal',
              gatewayName: 'Netherlands',
              containerName: 'gluetun-nl',
            },
          ],
          agentHosts: [{ id: 'far', name: 'Lab server' }],
        },
      },
      current,
    );

    expect(report.warnings.egressRoutes).toEqual([
      {
        deviceId: 'device-signal',
        name: 'Signal',
        gatewayName: 'Netherlands',
        containerName: 'gluetun-nl',
      },
    ]);
    expect(report.warnings.agentHosts).toEqual([
      { id: 'far', name: 'Lab server' },
    ]);
  });
});

it('warns of a GPU that this server does not have', () => {
  const missingRenderDevice = '/dev/dri/renderD129';
  const warningsOf = (staged: RestoreStagingResult) =>
    buildRestorePreflightReport('backup.zip', staged, current).warnings;
  expect(warningsOf({ ...staging, missingRenderDevice })).toMatchObject({
    missingRenderDevice,
  });
  expect(warningsOf(staging)).not.toHaveProperty('missingRenderDevice');
});

describe('buildRestorePreflightReport machines', () => {
  const restored = {
    ...staging,
    orchestrator: {
      ...staging.orchestrator,
      workspaces: [
        { id: 'kept', name: 'Kept', homeVolume: 'home-kept' },
        { id: 'lost', name: 'Lost', homeVolume: 'home-lost' },
        { id: 'clean', name: 'Clean', homeVolume: null },
      ],
    },
  };

  it('lists containers, counts the other parts and names the containers without files here', () => {
    const report = buildRestorePreflightReport('backup.zip', restored, {
      ...current,
      volumeNames: new Set(['home-kept']),
    });

    expect(report.containers).toEqual([
      { id: 'kept', name: 'Kept' },
      { id: 'lost', name: 'Lost' },
      { id: 'clean', name: 'Clean' },
    ]);
    expect(report.counts).toEqual({
      accounts: 1,
      workflows: 2,
      virtualMachineHosts: 1,
      containerTemplates: 3,
      remoteDesktops: 0,
    });
    expect(report.warnings.startsEmpty).toEqual([
      { kind: 'container-workspace', id: 'lost', name: 'Lost' },
    ]);
  });

  it('says nothing about files when Docker does not list the volumes', () => {
    const report = buildRestorePreflightReport('backup.zip', restored, {
      ...current,
      volumeNames: null,
    });

    expect(report.warnings).not.toHaveProperty('startsEmpty');
  });

  it('names what only this instance has, and running machines that lose files', () => {
    const report = buildRestorePreflightReport('backup.zip', restored, {
      ...current,
      machines: [
        {
          kind: 'container-workspace',
          id: 'kept',
          name: 'Kept',
          running: true,
          losesFiles: true,
        },
        {
          kind: 'android',
          id: 'local',
          name: 'Local',
          running: false,
          losesFiles: false,
        },
      ],
      externalDevices: [{ id: 'desk', name: 'Desk phone' }],
    });

    expect(report.onlyHere).toEqual([
      { id: 'local', name: 'Local', kind: 'android' },
      { id: 'desk', name: 'Desk phone', kind: 'external' },
    ]);
    expect(report.runningMachines).toEqual([
      {
        kind: 'container-workspace',
        id: 'kept',
        name: 'Kept',
        losesFiles: true,
      },
    ]);
  });
});
