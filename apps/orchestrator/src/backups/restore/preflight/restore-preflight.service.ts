import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LOCAL_ENGINE_HOST } from '../../../docker/contracts/docker-ordinary-resources.port';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  EXTERNAL_DEVICE_INVENTORY,
  type ExternalDeviceInventoryPort,
} from '../../../android-apps/contracts/external-device-inventory.port';
import { isMissingFileError } from '../../../common/errno';
import { errorBody } from '../../../common/errors/error-body';
import { getErrorMessage } from '../../../common/error-message';
import {
  DOCKER_VOLUME_ARCHIVE,
  type DockerVolumeArchivePort,
} from '../../../docker/contracts/docker-volume-archive.port';
import {
  DOCKER_VOLUME_SIZES,
  type DockerVolumeSizesPort,
} from '../../../docker/contracts/docker-volume-sizes.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../../instance-admission/contracts/instance-admission.port';
import {
  RESTORE_MACHINES,
  type RestoreMachines,
} from '../../../restore-machines/contracts/restore-machines.port';
import { BackupArchiveError } from '../../archive/backup-archive-error';
import { BackupArchiveReader } from '../../archive/backup-archive-reader';
import { BackupFilesService } from '../../files/backup-files.service';
import { BackupJobService } from '../../jobs/services/backup-job.service';
import {
  RESTORE_PREFLIGHTS_DIR,
  preflightStagingDir,
  readRestoreMarker,
} from '../restore-files';
import { restoreLayoutFromConfig } from '../restore-layout';
import {
  RESTORE_STAGER,
  RESTORE_STAGING_PHASES,
  refusedArchive,
  RestoreRefusedError,
  type RestoreRefusalCode,
  type RestoreStagerPort,
  type RestoreStagingResult,
} from '../restore-stager.port';
import {
  buildRestorePreflightReport,
  restoredVolumeNames,
  type RestorePreflightReport,
} from './restore-preflight-report';
import {
  filesystemFreeBytes,
  stagingSpaceNeeded,
  measureReplacedStateSpace,
} from './restore-space';

interface RestorePreflightError {
  code: RestoreRefusalCode | 'internal';
  message: string;
  details?: Record<string, unknown>;
}

const RESTORE_PREFLIGHT_PHASES = [
  'starting',
  ...RESTORE_STAGING_PHASES,
  'reporting',
] as const;
type RestorePreflightPhase = (typeof RESTORE_PREFLIGHT_PHASES)[number];

/** What a running check is doing; verifying reports the archive bytes checked so far. */
interface RestorePreflightProgress {
  phase: RestorePreflightPhase;
  bytesVerified: number;
  totalBytes: number | null;
}

export interface RestorePreflightView {
  id: string;
  status: 'running' | 'passed' | 'failed';
  fileName: string;
  /** Only while the check runs. */
  progress?: RestorePreflightProgress;
  error?: RestorePreflightError;
  report?: RestorePreflightReport;
  /** When a passed preflight stops being usable for a restore. */
  expiresAt?: string;
}

/** A passed preflight taken for one restore; its staging stays until the restore releases it. */
export interface ClaimedRestorePreflight {
  id: string;
  fileName: string;
  stagingDir: string;
  report: RestorePreflightReport;
}

interface Preflight {
  id: string;
  fileName: string;
  stagingDir: string;
  status: RestorePreflightView['status'];
  controller: AbortController;
  done: Promise<void>;
  progress: RestorePreflightProgress;
  error?: RestorePreflightError;
  report?: RestorePreflightReport;
  expiresAt?: Date;
  timer?: NodeJS.Timeout;
}

/** Timing a test can shorten. */
const RESTORE_PREFLIGHT_TIMING = Symbol('RESTORE_PREFLIGHT_TIMING');
interface RestorePreflightTiming {
  /** How long a passed preflight stays usable. */
  expiryMs: number;
}
const defaultTiming: RestorePreflightTiming = { expiryMs: 30 * 60_000 };

const GENERIC_FAILURE =
  'The backup could not be checked. See the orchestrator log.';

const failureOf = (error: unknown): RestorePreflightError | null => {
  const refusal =
    error instanceof BackupArchiveError ? refusedArchive(error) : error;
  if (!(refusal instanceof RestoreRefusedError)) return null;
  const { code, message, details } = refusal;
  return { code, message, ...(details ? { details } : {}) };
};

const unavailable = (message: string) =>
  new ConflictException(errorBody('restore_preflight_unavailable', message));

/**
 * Restore preflights: one at a time, each staging a backup in the
 * background (steps 1–6) into its own directory while the instance keeps
 * serving, then reporting what a restore would change. A passed preflight
 * is valid for one restore until it expires; starting a backup or another
 * preflight discards it.
 */
@Injectable()
export class RestorePreflightService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RestorePreflightService.name);
  private readonly timing: RestorePreflightTiming;
  private current: Preflight | null = null;

  constructor(
    @Inject(RESTORE_STAGER) private readonly stager: RestoreStagerPort,
    private readonly files: BackupFilesService,
    @Inject(BackupJobService)
    private readonly jobs: Pick<
      BackupJobService,
      'active' | 'onBackupStarting'
    >,
    @Inject(RESTORE_MACHINES)
    private readonly machines: ReadonlyArray<
      Pick<RestoreMachines, 'kind' | 'list'>
    >,
    @Inject(EXTERNAL_DEVICE_INVENTORY)
    private readonly externalDevices: ExternalDeviceInventoryPort,
    @Inject(DOCKER_VOLUME_ARCHIVE)
    private readonly volumes: Pick<
      DockerVolumeArchivePort,
      'listVolumes' | 'volumeFilesystemFreeBytes'
    >,
    @Inject(DOCKER_VOLUME_SIZES)
    private readonly volumeSizes: DockerVolumeSizesPort,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: Pick<InstanceAdmissionPort, 'state'>,
    private readonly config: ConfigService,
    @Optional()
    @Inject(RESTORE_PREFLIGHT_TIMING)
    timing?: Partial<RestorePreflightTiming>,
  ) {
    this.timing = { ...defaultTiming, ...timing };
  }

  /** Discards preflights when a backup starts, and staging an earlier run left behind. */
  async onModuleInit() {
    this.jobs.onBackupStarting(() => this.discard());
    await this.cleanUpStaging();
  }

  onModuleDestroy() {
    this.discard();
  }

  /** Whether a preflight is running, or passed and still usable. */
  get active() {
    return this.current !== null && this.current.status !== 'failed';
  }

  async start(request: {
    fileName: string;
    passphrase?: string;
    /** Recorded as the actor of the restored database's audit event. */
    requestedBy?: { userId: string; label: string } | null;
  }): Promise<RestorePreflightView> {
    if (this.admission.state === 'closed')
      throw new ConflictException(
        errorBody(
          'restore_in_progress',
          'A restore is in progress. Try again after Rebroid restarts.',
          { retryable: true },
        ),
      );
    if (await this.jobs.active())
      throw new ConflictException(
        errorBody(
          'backup_in_progress',
          'A backup is in progress. Wait for it to finish, then check the backup again.',
          { retryable: true },
        ),
      );
    const { path } = await this.files.resolve(request.fileName);
    this.discard();
    const id = randomUUID();
    const preflight: Preflight = {
      id,
      fileName: request.fileName,
      stagingDir: preflightStagingDir(this.files.directory, id),
      status: 'running',
      controller: new AbortController(),
      done: Promise.resolve(),
      progress: { phase: 'starting', bytesVerified: 0, totalBytes: null },
    };
    this.current = preflight;
    preflight.done = this.run(
      preflight,
      path,
      request.passphrase,
      request.requestedBy?.label,
    );
    return this.view(preflight);
  }

  get(id: string): RestorePreflightView {
    const preflight = this.current;
    if (preflight?.id !== id)
      throw new NotFoundException(
        errorBody(
          'not_found',
          'This restore check expired or was replaced. Check the backup again.',
        ),
      );
    return this.view(preflight);
  }

  /**
   * Takes a passed, unexpired preflight for one restore. `check` may refuse
   * the report by throwing, which leaves the preflight usable.
   */
  async claim(
    id: string,
    check: (report: RestorePreflightReport) => void = () => undefined,
  ): Promise<ClaimedRestorePreflight> {
    const preflight = this.current;
    if (preflight?.id !== id)
      throw unavailable(
        'This restore check expired or was replaced. Check the backup again.',
      );
    if (preflight.status !== 'passed' || !preflight.report)
      throw unavailable('This restore check has not passed.');
    check(preflight.report);
    clearTimeout(preflight.timer);
    this.current = null;
    return {
      id,
      fileName: preflight.fileName,
      stagingDir: preflight.stagingDir,
      report: preflight.report,
    };
  }

  /** Removes the staging of a claimed preflight whose restore was abandoned. */
  async release(claimed: Pick<ClaimedRestorePreflight, 'stagingDir'>) {
    await rm(claimed.stagingDir, { recursive: true, force: true });
  }

  /** Stops and removes the current preflight. */
  discard() {
    const preflight = this.current;
    if (!preflight) return;
    this.current = null;
    clearTimeout(preflight.timer);
    preflight.controller.abort(new Error('The restore check was discarded.'));
    void preflight.done
      .finally(() => rm(preflight.stagingDir, { recursive: true, force: true }))
      .catch((error: unknown) =>
        this.logger.warn(
          `Could not remove restore check ${preflight.id}: ${getErrorMessage(error)}`,
        ),
      );
  }

  /** Removes every preflight staging directory except the one a pending restore uses. */
  private async cleanUpStaging() {
    const root = join(this.files.directory, RESTORE_PREFLIGHTS_DIR);
    let names: string[];
    try {
      names = await readdir(root);
    } catch (error) {
      if (isMissingFileError(error)) return;
      throw error;
    }
    const pending = (await readRestoreMarker(this.files.directory))
      ?.preflightId;
    for (const name of names)
      if (name !== pending)
        await rm(join(root, name), { recursive: true, force: true });
  }

  private async run(
    preflight: Preflight,
    path: string,
    passphrase: string | undefined,
    actorLabel: string | undefined,
  ) {
    const { signal } = preflight.controller;
    try {
      await this.checkStagingSpace(path);
      signal.throwIfAborted();
      // The stager creates the staging directory itself and refuses an existing one.
      await mkdir(dirname(preflight.stagingDir), {
        recursive: true,
        mode: 0o700,
      });
      const staging = await this.stager.stage({
        archivePath: path,
        passphrase,
        stagingDir: preflight.stagingDir,
        signal,
        ...(actorLabel ? { actorLabel } : {}),
        onPhase: (phase) => {
          preflight.progress = { ...preflight.progress, phase };
        },
        onProgress: ({ bytesVerified, totalBytes }) => {
          preflight.progress = {
            ...preflight.progress,
            bytesVerified,
            totalBytes,
          };
        },
      });
      preflight.progress = { ...preflight.progress, phase: 'reporting' };
      signal.throwIfAborted();
      const report = await this.report(preflight.fileName, staging);
      signal.throwIfAborted();
      preflight.status = 'passed';
      preflight.report = report;
      preflight.expiresAt = new Date(Date.now() + this.timing.expiryMs);
      preflight.timer = setTimeout(() => {
        if (this.current === preflight) this.discard();
      }, this.timing.expiryMs);
      preflight.timer.unref();
    } catch (error) {
      if (signal.aborted) return;
      const failure = failureOf(error);
      if (!failure)
        this.logger.error(
          `Restore check ${preflight.id} failed: ${getErrorMessage(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      preflight.status = 'failed';
      preflight.error = failure ?? {
        code: 'internal',
        message: GENERIC_FAILURE,
      };
      await rm(preflight.stagingDir, { recursive: true, force: true });
    }
  }

  private async checkStagingSpace(path: string) {
    const reader = await BackupArchiveReader.open(path);
    let neededBytes: number;
    try {
      const description = await reader.describe();
      // The stager checks the space again, and alone once it has opened an encrypted backup.
      if (description.encrypted) return;
      neededBytes = stagingSpaceNeeded(description.manifest);
    } finally {
      reader.close();
    }
    const freeBytes = await this.files.freeBytes();
    if (freeBytes !== null && neededBytes > freeBytes)
      throw new RestoreRefusedError(
        'insufficient_space',
        'The backups directory does not have room to check this backup.',
        { neededBytes, freeBytes },
      );
  }

  private async report(fileName: string, staging: RestoreStagingResult) {
    const layout = restoreLayoutFromConfig(this.config);
    const volumeNames = await this.volumeNames();
    const [
      machines,
      externalDevices,
      backupsFreeBytes,
      volumesFreeBytes,
      uploadsFreeBytes,
      replacedState,
    ] = await Promise.all([
      this.currentMachines(),
      this.externalDevices.listExternalDevices(),
      this.files.freeBytes(),
      this.volumes.volumeFilesystemFreeBytes().catch(() => null),
      filesystemFreeBytes(layout.uploadsDir),
      measureReplacedStateSpace(layout).catch((error: unknown) => {
        this.logger.warn(
          `Could not measure the state a restore replaces: ${getErrorMessage(error)}`,
        );
        return null;
      }),
    ]);
    return buildRestorePreflightReport(fileName, staging, {
      machines,
      externalDevices,
      collidingVolumes: await this.collidingVolumes(staging, volumeNames),
      volumeNames,
      backupsFreeBytes,
      volumesFreeBytes,
      uploadsFreeBytes,
      replacedState,
    });
  }

  private async currentMachines() {
    const listed = await Promise.all(
      this.machines.map(async (machines) =>
        (await machines.list()).map((machine) => ({
          kind: machines.kind,
          ...machine,
        })),
      ),
    );
    return listed.flat();
  }

  /** Every volume on this server, or null when Docker cannot list them. */
  private async volumeNames(): Promise<ReadonlySet<string> | null> {
    try {
      return new Set(
        (await this.volumes.listVolumes()).map(({ name }) => name),
      );
    } catch (error) {
      this.logger.warn(
        `Could not list the volumes a restore replaces: ${getErrorMessage(error)}`,
      );
      return null;
    }
  }

  /** The volumes the restore writes into, or null when that is not known. */
  private async collidingVolumes(
    staging: RestoreStagingResult,
    volumeNames: ReadonlySet<string> | null,
  ) {
    if (!volumeNames) return null;
    const colliding = [...new Set(restoredVolumeNames(staging))].filter(
      (name) => volumeNames.has(name),
    );
    const sizes = await this.volumeSizes
      .of(LOCAL_ENGINE_HOST)
      .getCachedVolumeSizes(colliding);
    return sizes.map(({ volumeName, bytes }) => ({ volumeName, bytes }));
  }

  private view(preflight: Preflight): RestorePreflightView {
    return {
      id: preflight.id,
      status: preflight.status,
      fileName: preflight.fileName,
      ...(preflight.status === 'running'
        ? { progress: { ...preflight.progress } }
        : {}),
      ...(preflight.error ? { error: preflight.error } : {}),
      ...(preflight.report ? { report: preflight.report } : {}),
      ...(preflight.expiresAt
        ? { expiresAt: preflight.expiresAt.toISOString() }
        : {}),
    };
  }
}
