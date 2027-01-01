import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type {
  BackupJob as BackupJobView,
  BackupOptionsRequest,
} from '@rebroid/core/contracts/backups';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ANDROID_APPS_BACKUP,
  type AndroidAppsBackupPort,
} from '../../../android-apps/contracts/android-apps-backup.port';
import { errorBody } from '../../../common/errors/error-body';
import type { MultipartUploadRequest } from '../../../common/http-upload';
import { getErrorMessage } from '../../../common/error-message';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../../host-disk/contracts/host-disk.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../../instance-admission/contracts/instance-admission.port';
import {
  BACKUP_PASSPHRASE_MIN_LENGTH,
  isTooShortBackupPassphrase,
} from '../../archive/passphrase-key';
import { BackupFilesService } from '../../files/backup-files.service';
import { startMachinesAgain } from '../../machines/start-machines-again';
import type { BackupJob } from '../entities/backup-job.entity';
import {
  BackupJobsRepository,
  type BackupJobPatch,
} from '../persistence/backup-jobs.repository';
import { BackupArchiveBuilder } from './backup-archive-builder.service';
import { BackupEstimateService } from './backup-estimate.service';
import { BackupJobError } from './backup-job-error';
import { receiveWebSnapshot, type WebSnapshot } from './web-snapshot-receiver';
import {
  JOB_LOG,
  type JobLogPort,
  type OpenJob,
} from '../../../job-log/contracts/job-log.port';

export interface CreateBackupJobRequest {
  options: BackupOptionsRequest;
  /** Encrypts the backup. Empty or absent leaves it readable. */
  passphrase?: string;
  /** Goes into the file name. */
  label?: string;
  requestedBy: { userId: string; label: string };
}

/** Timing a test can shorten. */
const BACKUP_JOB_TIMING = Symbol('BACKUP_JOB_TIMING');
interface BackupJobTiming {
  /** How long a job waits for web's snapshot before it fails. */
  snapshotTimeoutMs: number;
  /** Minimum interval between progress writes to the job row. */
  progressIntervalMs: number;
}
const defaultTiming: BackupJobTiming = {
  snapshotTimeoutMs: 10 * 60_000,
  progressIntervalMs: 1_000,
};

const STAGING_DIRECTORY = '.jobs';
const GENERIC_FAILURE =
  'The backup failed. Check the orchestrator log for details.';

interface WaitingJob {
  includeUploads: boolean;
  passphrase: string | undefined;
  label: string | undefined;
  createdAt: Date;
  timer: NodeJS.Timeout;
  receiving: boolean;
}

const notRestartedDeviceSchema = z.object({
  deviceId: z.string(),
  name: z.string(),
  message: z.string(),
});

/** Stored devices that were not started again; anything malformed is left out. */
const parseNotRestartedDevices = (
  json: string,
): BackupJobView['devicesNotRestarted'] => {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value)
      ? value.flatMap((item) => {
          const device = notRestartedDeviceSchema.safeParse(item);
          return device.success ? [device.data] : [];
        })
      : [];
  } catch {
    return [];
  }
};

const parseIds = (json: string) => {
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
};

const present = (job: BackupJob): BackupJobView => ({
  id: job.id,
  status: job.status,
  phase: job.phase,
  bytesWritten: job.bytesWritten,
  estimatedBytes: job.estimatedBytes,
  fileName: job.fileName,
  error: job.error,
  devicesNotRestarted: parseNotRestartedDevices(job.notRestartedDevicesJson),
  createdAt: job.createdAt.toISOString(),
  startedAt: job.startedAt?.toISOString() ?? null,
  completedAt: job.completedAt?.toISOString() ?? null,
  ownerLabel: job.ownerLabel,
});

const phaseLines: Partial<Record<BackupJob['phase'], string>> = {
  databases: 'Saving the databases.',
  apks: 'Saving the uploaded files.',
  finalizing: 'Finishing the file.',
};

const endLog = (log: OpenJob, outcome: BackupJobPatch) => {
  if (outcome.status === 'cancelled') log.cancel();
  else if (outcome.status === 'failed')
    log.fail(outcome.error ?? GENERIC_FAILURE);
  else log.succeed();
};

/**
 * Backup jobs, one at a time. Creating a job checks the passphrase and the
 * space, then waits for web's database snapshot; the upload starts the build
 * in the background, admitted as `backup` work so a restore waits for it.
 * Backups of older releases could stop devices, so after an update that
 * interrupted one of them its devices are started again.
 */
@Injectable()
export class BackupJobService
  implements OnModuleInit, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(BackupJobService.name);
  private readonly waiting = new Map<string, WaitingJob>();
  private readonly running = new Map<
    string,
    { controller: AbortController; done: Promise<void> }
  >();
  private readonly timing: BackupJobTiming;
  private interruptedJobs: Array<{ id: string; deviceIds: string[] }> = [];
  private readonly startListeners: Array<() => unknown> = [];

  constructor(
    private readonly jobs: BackupJobsRepository,
    private readonly files: BackupFilesService,
    private readonly estimates: BackupEstimateService,
    private readonly builder: BackupArchiveBuilder,
    @Inject(ANDROID_APPS_BACKUP)
    private readonly devices: AndroidAppsBackupPort,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
    @Inject(JOB_LOG) private readonly jobLog: JobLogPort,
    @Optional() @Inject(BACKUP_JOB_TIMING) timing?: Partial<BackupJobTiming>,
  ) {
    this.timing = { ...defaultTiming, ...timing };
  }

  /** Fails jobs a restart interrupted and clears their files; their stopped devices start on bootstrap. */
  async onModuleInit() {
    const interrupted = await this.jobs.failActive(
      'The backup was interrupted by an orchestrator restart.',
    );
    this.interruptedJobs = interrupted.map((job) => ({
      id: job.id,
      deviceIds: parseIds(job.stoppedDeviceIdsJson),
    }));
    await this.files.prepareDirectory();
    await rm(join(this.files.directory, STAGING_DIRECTORY), {
      recursive: true,
      force: true,
    });
  }

  async onApplicationBootstrap() {
    const jobs = this.interruptedJobs;
    this.interruptedJobs = [];
    for (const job of jobs) {
      const notRestarted = await this.startDevices(job.deviceIds);
      if (notRestarted.length)
        await this.jobs.update(job.id, {
          notRestartedDevicesJson: JSON.stringify(notRestarted),
        });
    }
  }

  async onModuleDestroy() {
    for (const waiting of this.waiting.values()) clearTimeout(waiting.timer);
    for (const { controller } of this.running.values())
      controller.abort(new Error('The orchestrator is shutting down.'));
    await Promise.all([...this.running.values()].map(({ done }) => done));
  }

  /** Calls listener whenever a backup job is created, for example to discard a restore check. */
  onBackupStarting(listener: () => unknown) {
    this.startListeners.push(listener);
  }

  async create(request: CreateBackupJobRequest): Promise<BackupJobView> {
    this.admission.assertOpen('backup');
    const includeUploads = request.options.includeUploads ?? true;
    if (isTooShortBackupPassphrase(request.passphrase))
      throw new BadRequestException(
        errorBody(
          'validation',
          `The passphrase must be at least ${BACKUP_PASSPHRASE_MIN_LENGTH} characters.`,
          { fields: ['passphrase'] },
        ),
      );
    if (await this.jobs.findActive()) throw this.busy();
    await this.disk.assertRoom({ writesTo: this.files.directory });
    const estimate = await this.estimates.estimate(includeUploads);
    if (!estimate.fits)
      throw new HttpException(
        errorBody(
          'insufficient_space',
          'The backup will not fit in the backups directory.',
          {
            estimatedBytes: estimate.estimatedBytes,
            freeBytes: estimate.freeBytes,
          },
        ),
        HttpStatus.INSUFFICIENT_STORAGE,
      );
    const job = await this.jobs.createIfIdle({
      id: randomUUID(),
      ownerUserId: request.requestedBy.userId,
      ownerLabel: request.requestedBy.label,
      optionsJson: JSON.stringify({ includeUploads }),
      estimatedBytes: estimate.estimatedBytes,
    });
    if (!job) throw this.busy();
    for (const listener of this.startListeners) listener();
    const timer = setTimeout(() => {
      void this.expireSnapshotWait(job.id);
    }, this.timing.snapshotTimeoutMs);
    timer.unref();
    this.waiting.set(job.id, {
      includeUploads,
      passphrase: request.passphrase,
      label: request.label,
      createdAt: new Date(),
      timer,
      receiving: false,
    });
    return present(job);
  }

  /** Receives web's snapshot for a waiting job and starts building the archive. */
  async receiveWebSnapshot(
    id: string,
    request: MultipartUploadRequest,
  ): Promise<BackupJobView> {
    const job = await this.getJob(id);
    const waiting = this.waiting.get(id);
    if (
      !waiting ||
      waiting.receiving ||
      job.status !== 'queued' ||
      job.phase !== 'awaiting_web_snapshot'
    )
      throw new ConflictException(
        errorBody(
          'conflict',
          'This backup job is not waiting for a web snapshot.',
        ),
      );
    waiting.receiving = true;
    clearTimeout(waiting.timer);
    const stagingDir = join(this.files.directory, STAGING_DIRECTORY, id);
    let snapshot: WebSnapshot;
    try {
      await mkdir(stagingDir, { recursive: true, mode: 0o700 });
      snapshot = await receiveWebSnapshot(request, join(stagingDir, 'web'));
    } catch (error) {
      this.waiting.delete(id);
      await rm(stagingDir, { recursive: true, force: true });
      await this.finish(id, 'queued', {
        status: 'failed',
        error: 'Web could not hand over its database snapshot.',
      });
      throw error;
    }
    if (!this.waiting.delete(id)) {
      await rm(stagingDir, { recursive: true, force: true });
      throw new ConflictException(
        errorBody('conflict', 'This backup job was cancelled.'),
      );
    }

    const controller = new AbortController();
    const started = await this.jobs.transition(id, 'queued', {
      status: 'running',
      phase: 'preparing',
      startedAt: new Date(),
    });
    if (!started) {
      await rm(stagingDir, { recursive: true, force: true });
      throw new ConflictException(
        errorBody('conflict', 'This backup job was cancelled.'),
      );
    }
    const done = this.admission
      .admit('backup', () =>
        this.run(id, waiting, snapshot, stagingDir, controller),
      )
      .catch(async (error: unknown) => {
        // Admission closed between the checks: a restore is starting.
        await rm(stagingDir, { recursive: true, force: true });
        await this.finish(id, 'running', {
          status: 'failed',
          error: getErrorMessage(error),
        });
      })
      .finally(() => this.running.delete(id));
    this.running.set(id, { controller, done });
    return this.get(id);
  }

  async cancel(id: string): Promise<BackupJobView> {
    const job = await this.getJob(id);
    const running = this.running.get(id);
    if (running) {
      running.controller.abort(new Error('The backup was cancelled.'));
      await running.done;
      return this.get(id);
    }
    if (job.status === 'queued') {
      // A snapshot still arriving finds the job cancelled and is discarded.
      const waiting = this.waiting.get(id);
      if (waiting) clearTimeout(waiting.timer);
      this.waiting.delete(id);
      if (await this.finish(id, 'queued', { status: 'cancelled' }))
        return this.get(id);
      return this.cancel(id);
    }
    throw new ConflictException(
      errorBody('conflict', 'This backup job is no longer active.'),
    );
  }

  async get(id: string) {
    return present(await this.getJob(id));
  }

  async list() {
    return (await this.jobs.listRecent()).map(present);
  }

  /** The job holding the one backup slot, if any. */
  async active() {
    const job = await this.jobs.findActive();
    return job ? present(job) : null;
  }

  estimate({ includeUploads = true }: BackupOptionsRequest) {
    return this.estimates.estimate(includeUploads);
  }

  private async run(
    id: string,
    waiting: WaitingJob,
    snapshot: WebSnapshot,
    stagingDir: string,
    controller: AbortController,
  ) {
    const job = await this.getJob(id);
    const { includeUploads } = waiting;
    const fileName = this.files.freeFileName(waiting.createdAt, waiting.label);
    let lastProgress = 0;
    let progressWrite = Promise.resolve();
    let outcome: BackupJobPatch;
    const log = this.jobLog.start({
      kind: 'backup',
      subject: fileName,
      startedByUserId: job.ownerUserId,
    });
    try {
      await this.jobs.update(id, { fileName });
      const estimate = await this.estimates.estimate(
        includeUploads,
        await this.snapshotBytes(snapshot),
      );
      if (!estimate.fits)
        throw new BackupJobError(
          'The backup will not fit in the backups directory.',
          'insufficient_space',
        );
      const result = await this.builder.build({
        includeUploads,
        passphrase: waiting.passphrase,
        createdAt: waiting.createdAt,
        fileName,
        webSnapshot: snapshot,
        stagingDir,
        signal: controller.signal,
        onPhase: (phase) => {
          const line = phaseLines[phase];
          if (line) log.line(line);
          return this.jobs.update(id, { phase });
        },
        onWarning: (message) => log.line(message, 'warning'),
        onProgress: (bytesWritten) => {
          const now = Date.now();
          if (now - lastProgress < this.timing.progressIntervalMs) return;
          lastProgress = now;
          progressWrite = progressWrite
            .then(() => this.jobs.update(id, { bytesWritten }))
            .catch(() => undefined);
        },
      });
      outcome = { status: 'completed', bytesWritten: result.sizeBytes };
    } catch (error) {
      if (controller.signal.aborted) {
        outcome = { status: 'cancelled' };
      } else {
        if (!(error instanceof BackupJobError))
          this.logger.error(
            `Backup ${id} failed: ${getErrorMessage(error)}`,
            error instanceof Error ? error.stack : undefined,
          );
        outcome = {
          status: 'failed',
          error:
            error instanceof BackupJobError ? error.message : GENERIC_FAILURE,
        };
      }
    }
    await progressWrite;
    await rm(stagingDir, { recursive: true, force: true }).catch(
      () => undefined,
    );
    await this.finish(id, 'running', outcome);
    endLog(log, outcome);
  }

  /** Starts the devices that a backup of an older release stopped, and returns those it could not start. */
  private async startDevices(
    ids: readonly string[],
  ): Promise<BackupJobView['devicesNotRestarted']> {
    if (!ids.length) return [];
    const names = new Map(
      (await this.devices.list().catch(() => [])).map(({ id, name }) => [
        id,
        name,
      ]),
    );
    const notRestarted = await startMachinesAgain(
      [...new Set(ids)].map((id) => ({ id, name: names.get(id) ?? id })),
      ({ id }) => this.devices.start(id),
      'a backup',
      this.logger,
    );
    return notRestarted.map(({ machine, message }) => ({
      deviceId: machine.id,
      name: machine.name,
      message,
    }));
  }

  private async snapshotBytes(snapshot: WebSnapshot) {
    let total = 0;
    for (const path of [
      snapshot.databasePath,
      ...snapshot.icons.map((icon) => icon.path),
    ])
      total += (await stat(path)).size;
    return total;
  }

  private async expireSnapshotWait(id: string) {
    const waiting = this.waiting.get(id);
    if (!waiting || waiting.receiving) return;
    this.waiting.delete(id);
    await this.finish(id, 'queued', {
      status: 'failed',
      error: 'Web did not hand over its database snapshot in time.',
    }).catch((error: unknown) =>
      this.logger.warn(
        `Could not fail backup ${id} after its snapshot timed out: ${getErrorMessage(error)}`,
      ),
    );
  }

  private finish(id: string, from: BackupJob['status'], patch: BackupJobPatch) {
    return this.jobs.transition(id, from, {
      phase: 'done',
      completedAt: new Date(),
      ...patch,
    });
  }

  private async getJob(id: string) {
    const job = await this.jobs.findById(id);
    if (!job)
      throw new NotFoundException(
        errorBody('not_found', 'Backup job not found.'),
      );
    return job;
  }

  private busy() {
    return new ConflictException(
      errorBody(
        'backup_in_progress',
        'Another backup is in progress. Wait for it to finish, then try again.',
        { retryable: true },
      ),
    );
  }
}
