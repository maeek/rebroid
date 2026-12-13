import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  ANDROID_APPS_BACKUP,
  type AndroidAppsBackupPort,
} from '../../android-apps/contracts/android-apps-backup.port';
import { errorBody } from '../../common/errors/error-body';
import { getErrorMessage } from '../../common/error-message';
import {
  INSTANCE_ADMISSION,
  InstanceAdmissionDrainTimeoutError,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import {
  BACKUP_SETUP_ELIGIBILITY,
  type BackupSetupEligibilityPort,
} from '../contracts/backup-setup-eligibility.port';
import { BackupFilesService } from '../files/backup-files.service';
import { BackupJobService } from '../jobs/services/backup-job.service';
import { devicesToStop } from './preflight/restore-preflight-report';
import {
  RestorePreflightService,
  type ClaimedRestorePreflight,
} from './preflight/restore-preflight.service';
import {
  readRestoreResult,
  removeRestoreMarker,
  writeRestoreMarker,
  writeRestoreResult,
  type RestorePendingMarker,
  type RestoreRequester,
} from './restore-files';

export interface RestoreServiceRequest {
  preflightId: string;
  keepCurrentDeviceData: boolean;
  entryPoint: RestorePendingMarker['entryPoint'];
  requestedBy: RestoreRequester | null;
}

/** A device the restore stopped and could not start again when it was abandoned. */
interface RestoreDeviceNotRestarted {
  deviceId: string;
  name: string;
  message: string;
}

/** What stopped the last restore before it could restart Rebroid. */
export interface RestoreBlocker {
  deviceId: string | null;
  name: string | null;
  message: string;
  devicesNotRestarted?: RestoreDeviceNotRestarted[];
}

export interface RestoreStatus {
  state: 'idle' | 'preflight' | 'quiescing' | 'restarting';
  blockedBy?: RestoreBlocker;
}

/** The process supervisor that applies a pending restore on its next start. */
const RESTORE_SUPERVISOR = Symbol('RESTORE_SUPERVISOR');
interface RestoreSupervisor {
  /** The supervisor's PID, or null when the orchestrator runs without one. */
  supervisorPid(): number | null;
  /** Asks the supervisor to stop every role and start again in place. */
  requestRestart(pid: number): void;
}

const processSupervisor: RestoreSupervisor = {
  supervisorPid() {
    const value = process.env.REBROID_SUPERVISOR_PID?.trim();
    if (!value || !/^\d+$/.test(value)) return null;
    const pid = Number(value);
    return pid > 1 ? pid : null;
  },
  requestRestart(pid) {
    process.kill(pid, 'SIGUSR2');
  },
};

/** Timing a test can shorten. */
const RESTORE_TIMING = Symbol('RESTORE_TIMING');
interface RestoreTiming {
  /** How long quiescing waits for admitted work to settle. */
  drainTimeoutMs: number;
}
const defaultTiming: RestoreTiming = { drainTimeoutMs: 5 * 60_000 };

const restoreInProgress = () =>
  new ConflictException(
    errorBody(
      'restore_in_progress',
      'A restore is in progress. Try again after Rebroid restarts.',
      { retryable: true },
    ),
  );

/**
 * Schedules an in-place restore from a passed preflight. It closes instance
 * admission, waits for admitted work, stops every running device through the
 * normal Stop path, writes the restore-pending marker and asks the
 * supervisor to restart, which applies the restore before anything else
 * starts. If a device does not stop, the restore is abandoned: admission
 * reopens, devices it stopped start again and no marker is written.
 */
@Injectable()
export class RestoreService implements OnModuleDestroy {
  private readonly logger = new Logger(RestoreService.name);
  private readonly timing: RestoreTiming;
  private readonly supervisor: RestoreSupervisor;
  private readonly shutdown = new AbortController();
  private state: 'idle' | 'quiescing' | 'restarting' = 'idle';
  private blockedBy: RestoreBlocker | null = null;

  constructor(
    @Inject(RestorePreflightService)
    private readonly preflights: Pick<
      RestorePreflightService,
      'claim' | 'release' | 'active'
    >,
    @Inject(BackupJobService)
    private readonly jobs: Pick<BackupJobService, 'active'>,
    @Inject(ANDROID_APPS_BACKUP)
    private readonly devices: Pick<
      AndroidAppsBackupPort,
      'listDevices' | 'stopAndWait' | 'start'
    >,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: Pick<InstanceAdmissionPort, 'close' | 'reopen'>,
    @Inject(BACKUP_SETUP_ELIGIBILITY)
    private readonly setupEligibility: BackupSetupEligibilityPort,
    @Inject(BackupFilesService)
    private readonly files: Pick<BackupFilesService, 'directory'>,
    @Optional() @Inject(RESTORE_SUPERVISOR) supervisor?: RestoreSupervisor,
    @Optional() @Inject(RESTORE_TIMING) timing?: Partial<RestoreTiming>,
  ) {
    this.supervisor = supervisor ?? processSupervisor;
    this.timing = { ...defaultTiming, ...timing };
  }

  onModuleDestroy() {
    this.shutdown.abort(new Error('The orchestrator is shutting down.'));
  }

  status(): RestoreStatus {
    let state: RestoreStatus['state'] = this.state;
    if (state === 'idle' && this.preflights.active) state = 'preflight';
    return this.blockedBy ? { state, blockedBy: this.blockedBy } : { state };
  }

  async request(request: RestoreServiceRequest) {
    if (this.state !== 'idle') throw restoreInProgress();
    const pid = this.supervisor.supervisorPid();
    if (pid === null)
      throw new ConflictException(
        errorBody(
          'restore_requires_supervisor',
          'This deployment cannot restore in place because Rebroid does not run under its supervisor. Use the command-line restore.',
        ),
      );
    if (
      request.entryPoint === 'setup' &&
      !(await this.setupEligibility.check()).empty
    )
      throw new ConflictException(
        errorBody(
          'backup_setup_ineligible',
          'This instance already holds devices or workflows, so a backup cannot be restored from setup.',
        ),
      );
    if (await this.jobs.active())
      throw new ConflictException(
        errorBody(
          'backup_in_progress',
          'A backup is in progress. Wait for it to finish, then restore.',
          { retryable: true },
        ),
      );
    if (this.state !== 'idle') throw restoreInProgress();
    const claimed = await this.preflights.claim(
      request.preflightId,
      ({ space }) => {
        const fits = request.keepCurrentDeviceData
          ? space.fitsKeepingCurrentDeviceData
          : space.fitsDiscardingCurrentDeviceData;
        if (!fits)
          throw new HttpException(
            errorBody(
              'insufficient_space',
              'The restore will not fit: check free space for device data, the backups directory and the uploads directory.',
              {
                restoredVolumeBytes: space.restoredVolumeBytes,
                currentDeviceDataBytes: space.currentDeviceDataBytes,
                volumesFreeBytes: space.volumesFreeBytes,
                apkBytes: space.apkBytes,
                uploadsFreeBytes: space.uploadsFreeBytes,
                preRestoreCopyBytes: space.preRestoreCopyBytes,
                backupsFreeBytes: space.backupsFreeBytes,
              },
            ),
            HttpStatus.INSUFFICIENT_STORAGE,
          );
      },
    );
    this.state = 'quiescing';
    this.blockedBy = null;
    void this.quiesce(claimed, request, pid);
    return { state: 'quiescing' as const };
  }

  async result() {
    const result = await readRestoreResult(this.files.directory);
    if (!result)
      throw new NotFoundException(
        errorBody('not_found', 'No restore has run on this instance.'),
      );
    return result;
  }

  async dismissResult() {
    const result = await this.result();
    if (result.dismissedAt) return result;
    const dismissed = { ...result, dismissedAt: new Date().toISOString() };
    await writeRestoreResult(this.files.directory, dismissed);
    return dismissed;
  }

  private async quiesce(
    claimed: ClaimedRestorePreflight,
    request: RestoreServiceRequest,
    pid: number,
  ) {
    const stopped: Array<{ id: string; name: string }> = [];
    try {
      try {
        await this.admission.close({ timeoutMs: this.timing.drainTimeoutMs });
      } catch (error) {
        return await this.abandon(claimed, stopped, {
          deviceId: null,
          name: null,
          message:
            error instanceof InstanceAdmissionDrainTimeoutError
              ? `Work already running did not finish in time: ${error.pending.join(', ')}. Cancel it or wait for it to finish, then restore again.`
              : `Running work could not be drained: ${getErrorMessage(error)}`,
        });
      }
      for (const device of devicesToStop(await this.devices.listDevices())) {
        try {
          await this.devices.stopAndWait(device.id, this.shutdown.signal);
          stopped.push({ id: device.id, name: device.name });
        } catch (error) {
          return await this.abandon(claimed, stopped, {
            deviceId: device.id,
            name: device.name,
            message: getErrorMessage(error),
          });
        }
      }
      await writeRestoreMarker(this.files.directory, {
        preflightId: claimed.id,
        fileName: claimed.fileName,
        keepCurrentDeviceData: request.keepCurrentDeviceData,
        entryPoint: request.entryPoint,
        requestedBy: request.requestedBy,
        requestedAt: new Date().toISOString(),
      });
      try {
        this.supervisor.requestRestart(pid);
      } catch (error) {
        await removeRestoreMarker(this.files.directory);
        throw error;
      }
      this.state = 'restarting';
      this.logger.log(
        `Restore of ${claimed.fileName} scheduled; waiting for the supervisor to restart Rebroid.`,
      );
    } catch (error) {
      this.logger.error(
        `Could not schedule the restore: ${getErrorMessage(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      await this.abandon(claimed, stopped, {
        deviceId: null,
        name: null,
        message: 'Rebroid could not be asked to restart for the restore.',
      });
    }
  }

  private async abandon(
    claimed: ClaimedRestorePreflight,
    stopped: ReadonlyArray<{ id: string; name: string }>,
    blockedBy: RestoreBlocker,
  ) {
    this.admission.reopen();
    await this.preflights
      .release(claimed)
      .catch((error: unknown) =>
        this.logger.warn(
          `Could not remove restore staging ${claimed.id}: ${getErrorMessage(error)}`,
        ),
      );
    // Each device starts within its owner's open-device limit; one at the limit stays stopped.
    const devicesNotRestarted: RestoreDeviceNotRestarted[] = [];
    for (const { id, name } of stopped) {
      try {
        await this.devices.start(id);
      } catch (error) {
        this.logger.warn(
          `Could not start ${id} again after an abandoned restore: ${getErrorMessage(error)}`,
        );
        devicesNotRestarted.push({
          deviceId: id,
          name,
          // Only refusals meant for people; raw runtime failures stay in the log.
          message:
            error instanceof HttpException
              ? getErrorMessage(error)
              : 'The device could not be started. Check the orchestrator log for details.',
        });
      }
    }
    this.blockedBy = devicesNotRestarted.length
      ? { ...blockedBy, devicesNotRestarted }
      : blockedBy;
    this.state = 'idle';
  }
}
