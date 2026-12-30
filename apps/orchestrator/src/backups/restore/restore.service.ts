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
  CHANGE_BUS,
  type ChangeBus,
} from '../../browser-events/contracts/change-bus.port';
import { errorBody } from '../../common/errors/error-body';
import { getErrorMessage } from '../../common/error-message';
import {
  INSTANCE_ADMISSION,
  InstanceAdmissionDrainTimeoutError,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import {
  RESTORE_MACHINES,
  type RestoreMachines,
} from '../../restore-machines/contracts/restore-machines.port';
import {
  BACKUP_SETUP_ELIGIBILITY,
  type BackupSetupEligibilityPort,
} from '../contracts/backup-setup-eligibility.port';
import { BackupFilesService } from '../files/backup-files.service';
import { BackupJobService } from '../jobs/services/backup-job.service';
import { startMachinesAgain } from '../machines/start-machines-again';
import type { RestoredMachine } from './empty-machines';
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

/** What stopped the last restore before it could restart Rebroid. */
export interface RestoreBlocker {
  /** The machine that did not stop, if it was one. */
  machine: RestoredMachine | null;
  message: string;
  /** Machines the restore stopped and could not start again when it was abandoned. */
  notRestarted: Array<RestoredMachine & { message: string }>;
}

/** A machine the restore stopped, with the list it came from. */
interface StoppedMachine extends RestoredMachine {
  machines: RestoreMachines;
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
 * admission, waits for admitted work, stops every running machine through its
 * normal Stop path, writes the restore-pending marker and asks the
 * supervisor to restart, which applies the restore before anything else
 * starts. If a machine does not stop, the restore is abandoned: admission
 * reopens, machines it stopped start again and no marker is written.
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
    @Inject(RESTORE_MACHINES)
    private readonly machines: readonly RestoreMachines[],
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: Pick<InstanceAdmissionPort, 'close' | 'reopen'>,
    @Inject(BACKUP_SETUP_ELIGIBILITY)
    private readonly setupEligibility: BackupSetupEligibilityPort,
    @Inject(BackupFilesService)
    private readonly files: Pick<BackupFilesService, 'directory'>,
    @Inject(CHANGE_BUS) private readonly changes: Pick<ChangeBus, 'publish'>,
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
          'This instance already holds devices, virtual machine state or workflows, so a backup cannot be restored from setup.',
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
                uploadBytes: space.uploadBytes,
                uploadsFreeBytes: space.uploadsFreeBytes,
                preRestoreCopyBytes: space.preRestoreCopyBytes,
                backupsFreeBytes: space.backupsFreeBytes,
              },
            ),
            HttpStatus.INSUFFICIENT_STORAGE,
          );
      },
    );
    this.setState('quiescing');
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
    const stopped: StoppedMachine[] = [];
    try {
      try {
        await this.admission.close({ timeoutMs: this.timing.drainTimeoutMs });
      } catch (error) {
        return await this.abandon(claimed, stopped, {
          machine: null,
          message:
            error instanceof InstanceAdmissionDrainTimeoutError
              ? `Work already running did not finish in time: ${error.pending.join(', ')}. Cancel it or wait for it to finish, then restore again.`
              : `Running work could not be drained: ${getErrorMessage(error)}`,
        });
      }
      for (const machines of this.machines)
        for (const { id, name, running } of await machines.list()) {
          if (!running) continue;
          const machine = { kind: machines.kind, id, name };
          try {
            await machines.stopAndWait(id, this.shutdown.signal);
            stopped.push({ ...machine, machines });
          } catch (error) {
            return await this.abandon(claimed, stopped, {
              machine,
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
      this.setState('restarting');
      this.logger.log(
        `Restore of ${claimed.fileName} scheduled; waiting for the supervisor to restart Rebroid.`,
      );
    } catch (error) {
      this.logger.error(
        `Could not schedule the restore: ${getErrorMessage(error)}`,
        error instanceof Error ? error.stack : undefined,
      );
      await this.abandon(claimed, stopped, {
        machine: null,
        message: 'Rebroid could not be asked to restart for the restore.',
      });
    }
  }

  private async abandon(
    claimed: ClaimedRestorePreflight,
    stopped: readonly StoppedMachine[],
    blockedBy: Omit<RestoreBlocker, 'notRestarted'>,
  ) {
    this.admission.reopen();
    await this.preflights
      .release(claimed)
      .catch((error: unknown) =>
        this.logger.warn(
          `Could not remove restore staging ${claimed.id}: ${getErrorMessage(error)}`,
        ),
      );
    const notRestarted = await startMachinesAgain(
      stopped,
      ({ machines, id }) => machines.start(id),
      'an abandoned restore',
      this.logger,
    );
    this.setState('idle', {
      ...blockedBy,
      notRestarted: notRestarted.map(
        ({ machine: { kind, id, name }, message }) => ({
          kind,
          id,
          name,
          message,
        }),
      ),
    });
  }

  private setState(
    state: RestoreService['state'],
    blockedBy: RestoreBlocker | null = null,
  ) {
    this.state = state;
    this.blockedBy = blockedBy;
    this.changes.publish('restore', 'everyone');
  }
}
