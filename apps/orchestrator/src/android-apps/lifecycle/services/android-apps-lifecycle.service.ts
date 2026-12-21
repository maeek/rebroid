import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { CloneAndroidApplicationDto } from '../../common/dto/clone-android-application.dto';
import { CreateAndroidApplicationDto } from '../../common/dto/create-android-application.dto';
import { RemoveAndroidApplicationDto } from '../../common/dto/remove-android-application.dto';
import { UpdateAndroidApplicationDto } from '../../common/dto/update-android-application.dto';
import type { InactivityCandidate } from '../../common/utils/android-apps-inactivity.utils';
import { AndroidAppsRuntimeOperationGate } from '../../common/services/android-apps-runtime-operation-gate.service';
import { StartAndroidApplicationDto } from '../dto/start-android-application.dto';
import { SwitchApplicationProfileDto } from '../dto/switch-application-profile.dto';
import { UpdateAndroidApplicationApkDto } from '../dto/update-android-application-apk.dto';
import type { ApplicationImageAccess } from '../utils/application-image-access';
import { AndroidAppsConfigurationService } from './android-apps-configuration.service';
import { AndroidAppsPowerService } from './android-apps-power.service';
import { AndroidAppsRemovalService } from './android-apps-removal.service';
import { errorBody } from '../../../common/errors/error-body';
import {
  INSTANCE_ADMISSION,
  type AdmissionWork,
  type InstanceAdmissionPort,
} from '../../../instance-admission/contracts/instance-admission.port';

@Injectable()
export class AndroidAppsLifecycleService {
  private readonly pendingCommands = new Set<string>();

  constructor(
    private readonly configuration: AndroidAppsConfigurationService,
    private readonly power: AndroidAppsPowerService,
    private readonly removal: AndroidAppsRemovalService,
    private readonly runtimeOperations: AndroidAppsRuntimeOperationGate,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
  ) {}

  defaultImagePlayServices() {
    return this.configuration.defaultImagePlayServices();
  }

  create(
    dto: CreateAndroidApplicationDto,
    maxOpenApps?: number,
    imageAccess?: ApplicationImageAccess,
  ) {
    return this.admission.admit('device_change', () =>
      this.configuration.create(dto, maxOpenApps, imageAccess),
    );
  }

  clone(
    id: string,
    dto: CloneAndroidApplicationDto,
    maxOpenApps?: number,
    imageAccess?: ApplicationImageAccess,
  ) {
    return this.admission.admit('device_change', () =>
      this.configuration.clone(id, dto, maxOpenApps, imageAccess),
    );
  }

  update(
    id: string,
    dto: UpdateAndroidApplicationDto,
    imageAccess?: ApplicationImageAccess,
  ) {
    return this.admitCommand('device_change', id, () =>
      this.configuration.update(id, dto, imageAccess),
    );
  }

  switchProfile(id: string, dto: SwitchApplicationProfileDto) {
    return this.admitRuntimeCommand('device_change', id, () =>
      this.configuration.switchProfile(id, dto),
    );
  }

  deleteSavedProfile(id: string, profileName: string) {
    return this.admitCommand('device_change', id, () =>
      this.configuration.deleteSavedProfile(id, profileName),
    );
  }

  start(
    id: string,
    dto: StartAndroidApplicationDto = {},
    maxOpenApps?: number,
  ) {
    return this.admitRuntimeCommand('device_start', id, () =>
      this.power.start(id, dto, maxOpenApps),
    );
  }

  recreate(id: string, maxOpenApps?: number) {
    return this.admitRuntimeCommand('device_start', id, () =>
      this.power.recreate(id, maxOpenApps),
    );
  }

  stop(
    id: string,
    options: { reason?: string; details?: Record<string, unknown> } = {},
  ) {
    return this.runRuntimeCommand(id, () => this.power.stop(id, options));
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

  updateApk(id: string, dto: UpdateAndroidApplicationApkDto) {
    return this.admitCommand('device_change', id, () =>
      this.configuration.updateApk(id, dto),
    );
  }

  remove(id: string, query: RemoveAndroidApplicationDto) {
    return this.admitRuntimeCommand('device_change', id, () =>
      this.removal.request(id, query),
    );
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
