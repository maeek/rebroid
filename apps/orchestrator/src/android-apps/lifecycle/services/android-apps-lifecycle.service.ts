import { ConflictException, Inject, Injectable } from '@nestjs/common';
import type {
  CloneAndroidDevice,
  CreateAndroidDevice,
  RemoveAndroidDeviceQuery,
  StartAndroidDevice,
  UpdateAndroidDevice,
  UpdateAndroidDeviceApk,
} from '@rebroid/core/contracts/android-devices';
import type { InactivityCandidate } from '../../common/utils/android-apps-inactivity.utils';
import { AndroidAppsRuntimeOperationGate } from '../../common/services/android-apps-runtime-operation-gate.service';
import type { ApplicationImageAccess } from '../utils/application-image-access';
import { AndroidAppsConfigurationService } from './android-apps-configuration.service';
import { AndroidAppsCreationService } from './android-apps-creation.service';
import { AndroidRuntimeImageResolverService } from './android-runtime-image-resolver.service';
import { AndroidAppsPowerService } from './android-apps-power.service';
import { AndroidAppsRemovalService } from './android-apps-removal.service';
import { errorBody } from '../../../common/errors/error-body';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../../host-disk/contracts/host-disk.port';
import {
  INSTANCE_ADMISSION,
  type AdmissionWork,
  type InstanceAdmissionPort,
} from '../../../instance-admission/contracts/instance-admission.port';

@Injectable()
export class AndroidAppsLifecycleService {
  private readonly pendingCommands = new Set<string>();

  constructor(
    private readonly creation: AndroidAppsCreationService,
    private readonly configuration: AndroidAppsConfigurationService,
    private readonly power: AndroidAppsPowerService,
    private readonly removal: AndroidAppsRemovalService,
    private readonly runtimeOperations: AndroidAppsRuntimeOperationGate,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
    private readonly runtimeImages: AndroidRuntimeImageResolverService,
  ) {}

  defaultImagePlayServices() {
    return this.runtimeImages.defaultImagePlayServices();
  }

  create(
    dto: CreateAndroidDevice,
    maxOpenApps?: number,
    imageAccess?: ApplicationImageAccess,
  ) {
    return this.admitWithRoom('device_change', () =>
      this.creation.create(dto, maxOpenApps, imageAccess),
    );
  }

  clone(
    id: string,
    dto: CloneAndroidDevice,
    maxOpenApps?: number,
    imageAccess?: ApplicationImageAccess,
  ) {
    return this.admitWithRoom('device_change', () =>
      this.creation.clone(id, dto, maxOpenApps, imageAccess),
    );
  }

  update(
    id: string,
    dto: UpdateAndroidDevice,
    imageAccess?: ApplicationImageAccess,
  ) {
    return this.admitCommand('device_change', id, () =>
      this.configuration.update(id, dto, imageAccess),
    );
  }

  deleteSavedProfile(id: string, profileName: string) {
    return this.admitCommand('device_change', id, () =>
      this.configuration.deleteSavedProfile(id, profileName),
    );
  }

  start(id: string, dto: StartAndroidDevice = {}, maxOpenApps?: number) {
    return this.admitRuntimeCommand('device_start', id, () =>
      this.power.start(id, dto, maxOpenApps),
    );
  }

  /**
   * Starts a device that Rebroid stopped for a backup or a restore. It ran
   * before, so a disk that filled up since does not keep it off.
   */
  startAgain(id: string, maxOpenApps?: number) {
    return this.admitRuntimeCommand('device_start', id, () =>
      this.power.start(id, {}, maxOpenApps, { ranBefore: true }),
    );
  }

  recreate(id: string, maxOpenApps?: number) {
    return this.admitWithRoom('device_start', () =>
      this.runRuntimeCommand(id, () => this.power.recreate(id, maxOpenApps)),
    );
  }

  stop(
    id: string,
    options: { reason?: string; details?: Record<string, unknown> } = {},
  ) {
    return this.runRuntimeCommand(id, () => this.power.stop(id, options));
  }

  /** Stops a device that is started again next, unless the disk has no room for that start. */
  async stopForRestart(id: string) {
    await this.disk.assertRoom();
    return this.stop(id);
  }

  /**
   * Stops a device for turning Android off: drains its admitted work, ends its viewer sessions, stops it and
   * removes its container and per-device network. Profiles and the device record stay.
   */
  stopForFeatureShutdown(id: string) {
    return this.runRuntimeCommand(id, () =>
      this.power.stopAndSettle(id, {
        reason: 'feature_disabled',
        removeRuntime: true,
      }),
    );
  }

  async stopIfInactive(candidate: InactivityCandidate) {
    const { id } = candidate;
    if (this.pendingCommands.has(id)) return;
    await this.runCommand(id, () =>
      this.runtimeOperations.runIfIdle(id, () =>
        this.power.stopIfInactive(candidate),
      ),
    );
  }

  updateApk(id: string, dto: UpdateAndroidDeviceApk) {
    return this.admitCommand('device_change', id, () =>
      this.configuration.updateApk(id, dto),
    );
  }

  remove(id: string, query: RemoveAndroidDeviceQuery) {
    return this.admitRuntimeCommand('device_change', id, () =>
      this.removal.request(id, query),
    );
  }

  /** Asks for disk space before the command touches a device that runs. */
  private admitWithRoom<T>(work: AdmissionWork, operation: () => Promise<T>) {
    return this.admission.admit(work, async () => {
      await this.disk.assertRoom();
      return operation();
    });
  }

  /** New work waits for admission; Stop never does, so a restore can stop devices. */
  private admitCommand<T>(
    work: AdmissionWork,
    id: string,
    operation: () => Promise<T>,
  ) {
    return this.admission.admit(work, () => this.runCommand(id, operation));
  }

  private admitRuntimeCommand<T>(
    work: AdmissionWork,
    id: string,
    operation: () => Promise<T>,
  ) {
    return this.admission.admit(work, () =>
      this.runRuntimeCommand(id, operation),
    );
  }

  private runRuntimeCommand<T>(id: string, operation: () => Promise<T>) {
    return this.runCommand(id, () =>
      this.runtimeOperations.interrupt(id, operation),
    );
  }

  private async runCommand<T>(id: string, operation: () => Promise<T>) {
    if (this.pendingCommands.has(id)) {
      throw new ConflictException(
        errorBody(
          'application_busy',
          'Another command for this app is being processed. Try again in a moment.',
          { retryable: true },
        ),
      );
    }
    this.pendingCommands.add(id);
    try {
      return await operation();
    } finally {
      this.pendingCommands.delete(id);
    }
  }
}
