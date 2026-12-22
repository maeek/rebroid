import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { errorBody } from '../../../common/errors/error-body';
import { getErrorMessage } from '../../../common/error-message';
import {
  EGRESS_GATEWAYS,
  type EgressGatewaysPort,
} from '../../../egress-gateways/contracts/egress-gateways.port';
import {
  assertEgressRoutingEnabled,
  unknownEgressGatewayError,
} from '../../../egress-gateways/contracts/egress-routing';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import type { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsPolicyGate } from '../../common/services/android-apps-policy-gate.service';
import { AndroidAppsRuntimeStateReconciler } from '../../common/services/android-apps-runtime-state-reconciler.service';
import { AndroidAppsStateWriter } from '../../common/services/android-apps-state-writer.service';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import { AndroidApplicationsRepository } from '../../persistence/android-applications.repository';
import { AndroidAppsNetworkPolicyService } from './android-apps-network-policy.service';
import { AndroidAppsRuntimeNetworkService } from './android-apps-runtime-network.service';

/**
 * A device's internet route: Direct or through an egress gateway. A route
 * change is a firewall policy change, so it runs in the per-app policy gate
 * and applies to a running device immediately.
 */
@Injectable()
export class AndroidAppsEgressRouteService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(AndroidAppsEgressRouteService.name);
  private readonly unregister: Array<() => void> = [];

  constructor(
    private readonly policyGate: AndroidAppsPolicyGate,
    private readonly reconciler: AndroidAppsRuntimeStateReconciler,
    private readonly writer: AndroidAppsStateWriter,
    private readonly network: AndroidAppsNetworkPolicyService,
    private readonly runtimeNetwork: AndroidAppsRuntimeNetworkService,
    private readonly applications: AndroidApplicationsRepository,
    private readonly features: FeatureFlagsService,
    @Inject(EGRESS_GATEWAYS)
    private readonly gateways: EgressGatewaysPort,
  ) {}

  onModuleInit() {
    this.unregister.push(
      this.gateways.registerRouteReapplier((gatewayId) =>
        this.reapplyGatewayRoutes(gatewayId),
      ),
      this.gateways.registerRoutedDevices({
        listRouted: (gatewayId) =>
          this.applications.listEgressRouted(gatewayId),
        countRouted: () => this.applications.countEgressRouted(),
        findDevices: (ids) => this.applications.findDeviceNames(ids),
        routeChanged: (gatewayId) =>
          this.writer.announceEgressGateway(gatewayId),
      }),
    );
  }

  onModuleDestroy() {
    for (const unregister of this.unregister.splice(0)) unregister();
  }

  /**
   * Routes the device through the gateway, or sends it Direct with null.
   * `beforeChange` runs in the gate with the current route before it changes,
   * for example to record what an automation run must restore. Callers authorize.
   */
  setEgressRoute(
    id: string,
    gatewayId: string | null,
    {
      beforeChange,
    }: {
      beforeChange?: (previousGatewayId: string | null) => Promise<void>;
    } = {},
  ): Promise<AndroidApplication> {
    return this.policyGate.run(id, async () => {
      const app = await this.reconciler.reconcileById(id);
      if (gatewayId !== null) {
        assertEgressRoutingEnabled(this.features);
        const known = await this.gateways.describeGateways([gatewayId]);
        if (!known.has(gatewayId)) throw unknownEgressGatewayError('gatewayId');
      }
      await beforeChange?.(app.egressGatewayId);
      if (app.egressGatewayId !== gatewayId) {
        if (gatewayId === null) await this.saveRoute(app, null);
        else
          // Turning the features off checks for routed devices and writes in one step; this save
          // lands before that check or sees the features off.
          await this.features.runWithStableFlags(async () => {
            assertEgressRoutingEnabled(this.features);
            await this.saveRoute(app, gatewayId);
          });
      }
      return this.network.applyStoredPolicy(id);
    });
  }

  /**
   * Re-installs the policies of the gateway's running devices after the
   * gateway's egress network or address changed. A device whose policy is
   * refused (the agent still holds the gateway's previous section for other
   * devices) keeps its current rules; one complete snapshot then installs
   * every device's new section together.
   */
  async reapplyGatewayRoutes(gatewayId: string) {
    const ids =
      await this.applications.findRunningIdsByEgressGateway(gatewayId);
    const failed: string[] = [];
    for (const id of ids) {
      if (!(await this.reapplyDevice(id, gatewayId))) failed.push(id);
    }
    if (!failed.length) return;
    await this.network.reconcileNetworkPolicies();
    for (const id of failed) await this.reapplyDevice(id, gatewayId);
  }

  /** False when the device's policy could not be installed. */
  private async reapplyDevice(id: string, gatewayId: string) {
    try {
      return await this.policyGate.run(id, async () => {
        const app = await this.reconciler.reconcileById(id);
        if (
          app.egressGatewayId !== gatewayId ||
          app.status !== AndroidApplicationStatus.Running
        )
          return true;
        // Not fail-closed: a refused write leaves the device's current rules in place.
        const result = await this.runtimeNetwork.reconcilePolicy(app);
        return result.status === 'applied';
      });
    } catch (error) {
      this.logger.warn(
        `Could not re-apply the egress route of ${id}: ${getErrorMessage(error)}`,
      );
      return false;
    }
  }

  private async saveRoute(app: AndroidApplication, gatewayId: string | null) {
    if (await this.writer.saveEgressRoute(app, gatewayId)) return;
    throw new ConflictException(
      errorBody(
        'application_busy',
        'Wait for the device to finish starting before changing its internet route.',
        { statusCode: 409, retryable: true },
      ),
    );
  }
}
