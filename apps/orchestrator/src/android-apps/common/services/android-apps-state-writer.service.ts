import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { AndroidApplication } from '../../android-application.entity';
import {
  AndroidApplicationsRepository,
  type RuntimePreparationFields,
} from '../../persistence/android-applications.repository';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { AndroidAppRuntimeSnapshotsRepository } from '../../persistence/android-app-runtime-snapshots.repository';
import { viewerActivityRuntimeKey } from '../../persistence/android-runtime-identity';
import { AndroidAppsStatusService } from './android-apps-status.service';
import {
  CHANGE_BUS,
  type ChangeBus,
} from '../../../browser-events/contracts/change-bus.port';
import { errorBody } from '../../../common/errors/error-body';

export type AndroidApplicationLifecyclePatch = Partial<
  Pick<
    AndroidApplication,
    | 'status'
    | 'lifecycleStage'
    | 'statusMessage'
    | 'failure'
    | 'provisioningStartedAt'
    | 'provisioningCompletedAt'
    | 'lastStoppedAt'
    | 'removeDataOnRemoval'
    | 'containerId'
    | 'networkIp'
    | 'appliedRendering'
    | 'recreateContainerOnNextStart'
  >
>;

type StoredDevice = Pick<AndroidApplication, 'id' | 'ownerUserId'>;
type NetworkPolicyPatch = Parameters<
  AndroidApplicationsRepository['updateNetworkPolicyState']
>[1];

/**
 * Applying a policy again usually gives the same result at a later time. It
 * happens for every thumbnail too, so the time alone is not announced.
 */
const policyResultChanged = (
  app: AndroidApplication,
  patch: NetworkPolicyPatch,
) =>
  patch.networkPolicyStatus !== app.networkPolicyStatus ||
  patch.networkPolicyMessage !== app.networkPolicyMessage;

/** Device writes outside a lifecycle transition. Browsers are told of each one they can see, but not of viewer activity. */
@Injectable()
export class AndroidAppsStateWriter {
  constructor(
    private readonly applications: AndroidApplicationsRepository,
    private readonly status: AndroidAppsStatusService,
    private readonly snapshots: AndroidAppRuntimeSnapshotsRepository,
    @Inject(CHANGE_BUS) private readonly changes: Pick<ChangeBus, 'publish'>,
  ) {}

  async saveFields(
    app: AndroidApplication,
    ...fields: (keyof RuntimePreparationFields)[]
  ) {
    const changes: Partial<RuntimePreparationFields> = {};
    for (const field of fields) Object.assign(changes, { [field]: app[field] });
    const result = await this.applications.updateRuntimePreparation(
      app.id,
      changes,
    );
    if (result.affected !== 1)
      throw new ConflictException(
        errorBody(
          'application_state_changed',
          'The app changed while it was being prepared. Refresh and try again.',
        ),
      );
    this.announce(app);
  }

  async saveRuntimeReplacement(app: AndroidApplication) {
    await this.saveFields(
      app,
      'profileMode',
      'profileName',
      'volumeName',
      'containerId',
      'status',
      'lifecycleStage',
      'statusMessage',
      'lastStoppedAt',
    );
    await this.snapshots.deleteIfStale(app.id);
    const saved = await this.applications.findById(app.id);
    if (!saved)
      throw new ConflictException(
        errorBody(
          'application_state_changed',
          'The app changed while it was being prepared. Refresh and try again.',
        ),
      );
    return this.status.decorateApplication(saved);
  }

  async saveReconciledRuntime(
    previous: AndroidApplication,
    next: AndroidApplication,
  ) {
    const result = await this.applications.updateReconciledRuntime(
      previous,
      next,
    );
    if (result.affected !== 1) return false;
    this.announce(previous);
    if (
      previous.status === AndroidApplicationStatus.Running &&
      (next.status !== AndroidApplicationStatus.Running ||
        next.containerId !== previous.containerId)
    ) {
      await this.snapshots.deleteIfStale(next.id);
    }
    return true;
  }

  async setApkPackageName(app: StoredDevice, apkPackageName: string) {
    await this.applications.updateApkPackageName(app.id, apkPackageName);
    this.announce(app);
  }

  /** `app` still has the result that `patch` replaces. */
  async setNetworkPolicyState(
    app: AndroidApplication,
    patch: NetworkPolicyPatch,
  ) {
    await this.applications.updateNetworkPolicyState(app.id, patch);
    if (patch.lastStartedAt || policyResultChanged(app, patch))
      this.announce(app);
  }

  async recordViewerActivity(app: AndroidApplication) {
    const observedAt = new Date();
    await this.applications.updateViewerActivity(app, observedAt);
    return observedAt;
  }

  async recordOwnedViewerActivity(
    id: string,
    ownerUserId: string,
    runtimeKey: string,
  ) {
    const requireRuntime = async () => {
      const runtime = await this.applications.findOwnedViewerActivityRuntime(
        id,
        ownerUserId,
      );
      if (!runtime)
        throw new ForbiddenException(
          'Viewer activity requires application ownership.',
        );
      if (
        runtime.status !== AndroidApplicationStatus.Running ||
        !runtime.containerId ||
        viewerActivityRuntimeKey(runtime) !== runtimeKey
      ) {
        throw new ConflictException(
          errorBody(
            'application_state_changed',
            'The app runtime changed. Reopen the viewer.',
          ),
        );
      }
      return runtime;
    };

    const runtime = await requireRuntime();
    const observedAt = new Date();
    const result = await this.applications.updateViewerActivity(
      runtime,
      observedAt,
      ownerUserId,
    );
    if (result.affected === 1) return observedAt;
    const current = await requireRuntime();
    // A concurrent heartbeat may already have recorded the same or a later time.
    return current.lastScrcpyActivityAt ?? observedAt;
  }

  async recordViewerNetworkPolicy(
    app: AndroidApplication,
    result: {
      status: AndroidApplication['networkPolicyStatus'];
      message: string;
    },
  ) {
    const patch = {
      networkPolicyStatus: result.status,
      networkPolicyMessage: result.message,
      networkPolicyAppliedAt: new Date(),
    };
    const update = await this.applications.updateViewerNetworkPolicyState(
      app,
      patch,
    );
    if (update.affected !== 1) return false;
    if (policyResultChanged(app, patch)) this.announce(app);
    return true;
  }

  async saveEgressRoute(app: StoredDevice, egressGatewayId: string | null) {
    const result = await this.applications.updateEgressRoute(
      app.id,
      egressGatewayId,
    );
    if (result.affected !== 1) return false;
    this.announce(app);
    return true;
  }

  async saveNetworkPolicyConfiguration(
    app: StoredDevice,
    patch: Parameters<
      AndroidApplicationsRepository['updateNetworkPolicyConfiguration']
    >[1],
  ) {
    const result = await this.applications.updateNetworkPolicyConfiguration(
      app.id,
      patch,
    );
    if (result.affected !== 1) return false;
    this.announce(app);
    return true;
  }

  /** Devices show the name and state of their gateway, though none of it is saved with them. */
  async announceEgressGateway(gatewayId: string) {
    const owners = await this.applications.findEgressRoutedOwners(gatewayId);
    for (const ownerUserId of owners) this.announce({ ownerUserId });
  }

  private announce({ ownerUserId }: Pick<StoredDevice, 'ownerUserId'>) {
    this.changes.publish('devices', { ownerUserId });
  }
}
