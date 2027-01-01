import {
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { AndroidApplication } from '../android-application.entity';
import { AndroidAppsLifecycleService } from '../lifecycle/services/android-apps-lifecycle.service';
import type { StartAndroidDevice } from '@rebroid/core/contracts/android-devices';
import { AndroidAppsLibraryApkService } from '../provisioning/services/android-apps-library-apk.service';
import { AndroidAppsNetworkPolicyService } from '../network/services/android-apps-network-policy.service';
import { AndroidAppsEgressRouteService } from '../network/services/android-apps-egress-route.service';
import { AndroidAppsQueryService } from '../common/services/android-apps-query.service';
import { AndroidAppsRuntimeStateReconciler } from '../common/services/android-apps-runtime-state-reconciler.service';
import { AndroidAppsDisplaySidecarService } from '../viewer/services/android-apps-display-sidecar.service';
import { AndroidAppsSidecarAdbService } from '../viewer/services/android-apps-sidecar-adb.service';
import type {
  AndroidAppsAutomationPort,
  AndroidAutomationAdapters,
  AndroidAutomationApplication,
  AndroidAutomationEgressRoute,
  AndroidAutomationEgressRouteChange,
  AndroidAutomationTarget,
  AndroidConnectedAdapters,
  ManagedAutomationTarget,
} from '../contracts/android-apps-automation.port';
import { AndroidAppsRuntimeOperationGate } from '../common/services/android-apps-runtime-operation-gate.service';
import { ExternalAutomationDeviceService } from '../external/devices/external-automation-device.service';

@Injectable()
export class AndroidAppsFacadeService implements AndroidAppsAutomationPort {
  constructor(
    private readonly lifecycle: AndroidAppsLifecycleService,
    private readonly network: AndroidAppsNetworkPolicyService,
    private readonly queries: AndroidAppsQueryService,
    private readonly reconciler: AndroidAppsRuntimeStateReconciler,
    private readonly display: AndroidAppsDisplaySidecarService,
    private readonly adb: AndroidAppsSidecarAdbService,
    private readonly runtimeOperations: AndroidAppsRuntimeOperationGate,
    private readonly egressRoutes: AndroidAppsEgressRouteService,
    private readonly libraryApks: AndroidAppsLibraryApkService,
    @Optional()
    private readonly externalAutomation?: ExternalAutomationDeviceService,
  ) {}

  get(id: string): Promise<AndroidApplication> {
    return this.queries.getStored(id);
  }

  async getAutomationDevice(id: string): Promise<AndroidAutomationApplication> {
    return (await this.externalAutomation?.find(id)) ?? this.get(id);
  }

  async applyPlatformContainerChange(
    applicationId: string,
    containerId: string,
    operation: () => Promise<void>,
  ) {
    await this.runtimeOperations.interrupt(applicationId, async () => {
      const app = await this.queries
        .getStored(applicationId)
        .catch((error: unknown) => {
          if (error instanceof NotFoundException) return null;
          throw error;
        });
      await operation();
      if (app?.containerId === containerId)
        await this.reconciler.reconcileOne(app);
    });
  }

  async withPlatformContainerTerminal(
    applicationId: string,
    containerId: string,
    startedAt: string,
    controller: AbortController,
    operation: () => Promise<void>,
  ) {
    const app = await this.queries.getStored(applicationId);
    await this.runtimeOperations.withCurrentRuntime(
      app,
      controller.signal,
      async (current, managedAdbHost) => {
        if (
          current.containerId !== containerId ||
          current.containerStartedAt !== startedAt ||
          !managedAdbHost
        ) {
          throw new ConflictException('The managed Android runtime changed.');
        }
        await operation();
      },
      () => controller.abort(),
    );
  }

  async setEgressRoute(
    id: string,
    gatewayId: string | null,
    change: AndroidAutomationEgressRouteChange = {},
  ): Promise<AndroidAutomationEgressRoute> {
    const app = await this.egressRoutes.setEgressRoute(id, gatewayId, change);
    return {
      egressGatewayId: app.egressGatewayId,
      networkPolicyStatus: app.networkPolicyStatus,
      networkPolicyMessage: app.networkPolicyMessage,
    };
  }

  automationAdapters(canUseInternet: boolean): AndroidAutomationAdapters {
    return {
      adb: this.adb,
      apks: this.libraryApks,
      display: this.display,
      networkPolicy: {
        updateNetworkPolicy: (id, input) =>
          this.network.updateNetworkPolicy(id, input, canUseInternet),
        changeAllowedCidr: (id, change) =>
          this.network.changeAllowedCidr(id, change, canUseInternet),
      },
    };
  }

  connectedDeviceAdapters(): AndroidConnectedAdapters {
    const external = this.externalAutomation;
    if (!external)
      throw new ConflictException('External devices are unavailable.');
    return {
      ...external.adapters(),
      apks: {
        install: (app, apkId, limits) =>
          this.libraryApks.installWith(apkId, app.ownerUserId, (filePath) =>
            external.installApk(app, filePath, limits),
          ),
      },
    };
  }

  connectExternalUnattended(
    id: string,
    ownerUserId: string,
    limits: { maxOpenDevices?: number; maxSessionSeconds?: number },
    signal: AbortSignal,
  ) {
    if (!this.externalAutomation)
      throw new ConflictException('External devices are unavailable.');
    return this.externalAutomation.connectUnattended(
      id,
      ownerUserId,
      limits,
      signal,
    );
  }

  async releaseExternalUnattended(id: string, attachmentId: string) {
    await this.externalAutomation?.releaseUnattended(id, attachmentId);
  }

  captureAutomationTarget(
    app: AndroidAutomationApplication,
    signal: AbortSignal,
  ) {
    if (app.kind === 'external') {
      return this.externalAutomation!.assertCurrent(app, signal);
    }
    return this.runtimeOperations.capture(app, signal);
  }

  withAutomationTarget<T>(
    expected: AndroidAutomationTarget,
    signal: AbortSignal | undefined,
    operation: (app: AndroidAutomationApplication) => Promise<T>,
  ) {
    if (expected.kind === 'external') {
      return this.externalAutomation!.assertCurrent(expected, signal).then(
        async (device) => {
          const result = await operation(device);
          await this.externalAutomation!.assertCurrent(expected, signal);
          return result;
        },
      );
    }
    return this.runtimeOperations.run(expected, signal, operation);
  }

  holdDisplaySize(target: ManagedAutomationTarget, holdId: string) {
    return this.runtimeOperations.run(target, undefined, (app) =>
      this.adb.holdDisplaySize(app, holdId),
    );
  }

  releaseDisplaySize(target: ManagedAutomationTarget, holdId: string) {
    return this.runtimeOperations.run(target, undefined, (app) =>
      this.adb.releaseDisplaySize(app, holdId),
    );
  }

  start(
    id: string,
    dto: StartAndroidDevice = {},
    maxOpenApps?: number,
  ): Promise<AndroidApplication> {
    return this.lifecycle.start(id, dto, maxOpenApps);
  }
}
