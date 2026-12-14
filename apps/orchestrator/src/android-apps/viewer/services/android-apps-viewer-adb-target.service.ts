import { Inject, Injectable, Logger } from '@nestjs/common';
import { isRedroidRuntime } from '@rebroid/core/android/redroid-runtime';
import { getErrorMessage } from '../../../common/error-message';
import { OperationDeadline } from '../../../common/operation-deadline';
import {
  ADB_TARGET_PREPARATION,
  type AdbTargetPreparation,
  type AdbTargetPreparationPort,
} from '../../../display-sidecar-adb/contracts/adb-target-preparation.port';
import {
  DOCKER_SIDECAR_NETWORK,
  type DockerSidecarNetworkPort,
} from '../../../docker/contracts/docker-sidecar-network.port';
import { NetworkPolicyService } from '../../../network-policy/services/network-policy.service';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsLogService } from '../../common/services/android-apps-log.service';
import { AndroidAppsPolicyGate } from '../../common/services/android-apps-policy-gate.service';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { AndroidAppsStateWriter } from '../../common/services/android-apps-state-writer.service';
import { AndroidAppsTcpAdbService } from '../../common/services/android-apps-tcp-adb.service';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { runtimeIdentityKey } from '../../persistence/android-runtime-identity';
import { coalesceByKey } from '../utils/coalesce-by-key';
import {
  readinessFingerprint,
  ViewerRuntimeChangedError,
  type ProvisionedAdbReadiness,
} from '../utils/viewer-runtime';

/**
 * Verifies the stored viewer runtime, refreshes its outbound policy under the
 * per-app policy gate, and connects the display sidecar to its ADB target.
 */
@Injectable()
export class AndroidAppsViewerAdbTargetService {
  private readonly logger = new Logger(AndroidAppsViewerAdbTargetService.name);
  private readonly networkReleases = new Map<string, Promise<unknown>>();
  private readonly adbTargetPreparations = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(DOCKER_SIDECAR_NETWORK)
    private readonly sidecar: DockerSidecarNetworkPort,
    private readonly tcpAdb: AndroidAppsTcpAdbService,
    private readonly networkPolicy: NetworkPolicyService,
    private readonly logs: AndroidAppsLogService,
    private readonly writer: AndroidAppsStateWriter,
    private readonly queries: AndroidAppsQueryService,
    private readonly policyGate: AndroidAppsPolicyGate,
    @Inject(ADB_TARGET_PREPARATION)
    private readonly adbTargets: AdbTargetPreparationPort,
  ) {}

  /** Whether the app's sidecar network is being released. */
  isReleasing(applicationId: string) {
    return this.networkReleases.has(applicationId);
  }

  /** Runs one network release per app; viewer preparation fails meanwhile. */
  trackRelease(applicationId: string, release: () => Promise<void>) {
    return coalesceByKey(this.networkReleases, applicationId, release);
  }

  /** The stored runtime, when it is still the running runtime the caller saw. */
  async currentViewerRuntime(expected: AndroidApplication) {
    const app = await this.queries.getStored(expected.id);
    if (
      this.networkReleases.has(expected.id) ||
      !app.containerId ||
      app.status !== AndroidApplicationStatus.Running ||
      runtimeIdentityKey(app) !== runtimeIdentityKey(expected)
    ) {
      throw new ViewerRuntimeChangedError();
    }
    return app;
  }

  prepareScrcpyAdbTarget(
    app: AndroidApplication,
    adbHost: string,
    provisioned?: ProvisionedAdbReadiness,
    purpose: AdbTargetPreparation = 'interactive',
  ) {
    const targetKey = [
      app.id,
      app.containerId,
      app.networkName,
      app.lastStartedAt,
      app.networkPolicyRevision,
      adbHost,
      app.adbPort,
    ];
    const key = JSON.stringify([...targetKey, purpose]);
    const otherPurpose =
      purpose === 'interactive' ? 'transport' : 'interactive';
    const preceding = this.adbTargetPreparations.get(
      JSON.stringify([...targetKey, otherPurpose]),
    );
    return coalesceByKey(this.adbTargetPreparations, key, async () => {
      // Two preparations for the same runtime must not race to reconnect ADB.
      await preceding?.catch(() => undefined);
      return this.prepareScrcpyAdbTargetOnce(
        app,
        adbHost,
        provisioned,
        purpose,
      );
    });
  }

  private async prepareScrcpyAdbTargetOnce(
    app: AndroidApplication,
    adbHost: string,
    provisioned: ProvisionedAdbReadiness | undefined,
    purpose: AdbTargetPreparation,
  ) {
    const current = await this.refreshNetworkPolicy(app);
    const provisionedProof =
      provisioned &&
      provisioned.runtime === readinessFingerprint(current) &&
      provisioned.sidecarGeneration === this.sidecar.adbTargetGeneration &&
      provisioned.expiresAt > performance.now()
        ? provisioned
        : undefined;
    if (
      provisionedProof &&
      (provisionedProof.purpose === 'interactive' || purpose === 'transport')
    ) {
      return provisionedProof.target;
    }
    // Provisioning proved TCP ADB on this runtime moments ago; a headless
    // proof only lacks the display wake-up that the connect below performs.
    if (!provisionedProof) await this.ensureRedroidTcpAdb(app);

    await this.logs.append(app.id, 'Preparing display sidecar ADB target', {
      networkName: app.networkName,
      containerName: app.containerName,
      containerId: app.containerId,
      adbHost,
      adbPort: app.adbPort,
    });

    const result =
      purpose === 'interactive'
        ? await this.adbTargets.connectAdb(adbHost, app.adbPort)
        : await this.adbTargets.connectAdb(
            adbHost,
            app.adbPort,
            undefined,
            undefined,
            purpose,
          );
    await this.logs.append(app.id, 'Display sidecar ADB target prepared', {
      adbHost,
      adbPort: app.adbPort,
      configured: result.configured,
      connected: result.connected,
      message: result.message,
      error: result.error?.message ?? null,
      errorCode: result.error?.code ?? null,
    });

    return result;
  }

  private refreshNetworkPolicy(expected: AndroidApplication) {
    return this.policyGate.run(expected.id, async () => {
      const app = await this.currentViewerRuntime(expected);
      if (!app.networkPolicyEnabled) return app;
      const result = await this.networkPolicy.refreshViewerPolicy(app);
      if (!(await this.writer.recordViewerNetworkPolicy(app, result))) {
        throw new ViewerRuntimeChangedError();
      }
      if (result.status !== 'applied') {
        throw new Error(
          `Outbound policy enforcement failed: ${result.message}`,
        );
      }
      return app;
    });
  }

  /** Recovered Redroid containers may be running before provisioning enabled TCP ADB. */
  private async ensureRedroidTcpAdb(app: AndroidApplication) {
    if (
      !app.containerId ||
      !isRedroidRuntime(app.containerImage, app.runtimeKind)
    ) {
      return;
    }

    try {
      const result = await this.tcpAdb.prepare(
        { containerId: app.containerId, adbPort: app.adbPort },
        new OperationDeadline(10_000),
      );
      await this.logs.append(app.id, 'Redroid TCP ADB ensured for viewer', {
        adbPort: app.adbPort,
        message: result.stdout.trim(),
      });
    } catch (error) {
      const message = getErrorMessage(error);
      this.logger.warn(
        `Could not ensure Redroid TCP ADB for viewer ${app.id}: ${message}`,
      );
      await this.logs.append(
        app.id,
        'Redroid TCP ADB ensure failed for viewer',
        { adbPort: app.adbPort, message },
      );
    }
  }
}
