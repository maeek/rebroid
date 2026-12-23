import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  allowsBroadInternetAccess,
  normalizeIpv4Cidr,
  parseAllowCidrs,
} from '@rebroid/core/firewall/policy';
import { AndroidApplication } from '../../android-application.entity';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { AndroidAppsPolicyGate } from '../../common/services/android-apps-policy-gate.service';
import { AndroidAppsRuntimeStateReconciler } from '../../common/services/android-apps-runtime-state-reconciler.service';
import { AndroidAppsStateWriter } from '../../common/services/android-apps-state-writer.service';
import type { UpdateAndroidDeviceNetworkPolicy } from '@rebroid/core/contracts/android-devices';
import { AndroidAppsRuntimeNetworkService } from './android-apps-runtime-network.service';
import { AndroidApplicationStatus } from '../../contracts/android-application-status';
import type { AndroidAutomationCidrChange } from '../../contracts/android-apps-automation.port';
import {
  FirewallReconciliationSupersededError,
  NetworkPolicyService,
} from '../../../network-policy/services/network-policy.service';
import { FeatureFlagsService } from '../../../feature-flags/feature-flags.service';
import { requiresFirewallPolicy } from '../../../network-policy/contracts/firewall-policy-requirement';

@Injectable()
export class AndroidAppsNetworkPolicyService {
  constructor(
    private readonly runtimeNetwork: AndroidAppsRuntimeNetworkService,
    private readonly queries: AndroidAppsQueryService,
    private readonly reconciler: AndroidAppsRuntimeStateReconciler,
    private readonly writer: AndroidAppsStateWriter,
    private readonly networkPolicy: NetworkPolicyService,
    private readonly features: FeatureFlagsService,
    private readonly policyGate: AndroidAppsPolicyGate,
  ) {}

  updateNetworkPolicy(
    id: string,
    dto: UpdateAndroidDeviceNetworkPolicy,
    canUseInternet: boolean,
  ) {
    return this.policyGate.run(id, () =>
      this.saveAndApplyPolicy(id, () => dto, canUseInternet),
    );
  }

  changeAllowedCidr(
    id: string,
    change: AndroidAutomationCidrChange,
    canUseInternet: boolean,
  ) {
    const cidr = normalizeIpv4Cidr(change.cidr);
    if (!cidr)
      throw new BadRequestException('CIDR must be an IPv4 address or CIDR.');
    return this.policyGate.run(id, () =>
      this.saveAndApplyPolicy(
        id,
        (app) => {
          const cidrs = new Set(parseAllowCidrs(app.networkPolicyAllowCidrs));
          if (change.operation === 'add') cidrs.add(cidr);
          else cidrs.delete(cidr);
          return { networkPolicyAllowCidrs: [...cidrs] };
        },
        canUseInternet,
      ),
    );
  }

  private async saveAndApplyPolicy(
    id: string,
    resolveUpdate: (
      app: AndroidApplication,
    ) => UpdateAndroidDeviceNetworkPolicy,
    canUseInternet: boolean,
  ) {
    const app = await this.reconciler.reconcileById(id);
    const dto = resolveUpdate(app);
    const restricted = dto.networkPolicyEnabled ?? app.networkPolicyEnabled;
    const allowInternet =
      dto.networkPolicyAllowInternet ?? app.networkPolicyAllowInternet;
    if (restricted || app.egressGatewayId) {
      this.features.assertEnabled('feature.firewall');
    }
    if (
      dto.networkPolicyEnabled !== undefined ||
      dto.networkPolicyAllowCidrs !== undefined ||
      dto.networkPolicyAllowInternet !== undefined
    ) {
      if (
        !canUseInternet &&
        (!restricted ||
          allowInternet ||
          allowsBroadInternetAccess(
            dto.networkPolicyAllowCidrs ??
              parseAllowCidrs(app.networkPolicyAllowCidrs),
          ))
      ) {
        throw new ForbiddenException({
          code: 'network_egress_forbidden',
          message: 'You do not have permission to allow broad internet access.',
        });
      }
      const saved = await this.writer.saveNetworkPolicyConfiguration(app, {
        ...(dto.networkPolicyEnabled === undefined
          ? {}
          : { networkPolicyEnabled: dto.networkPolicyEnabled }),
        ...(dto.networkPolicyAllowInternet === undefined
          ? {}
          : { networkPolicyAllowInternet: dto.networkPolicyAllowInternet }),
        ...(dto.networkPolicyAllowCidrs === undefined
          ? {}
          : {
              networkPolicyAllowCidrs: JSON.stringify(
                dto.networkPolicyAllowCidrs,
              ),
            }),
      });
      if (!saved)
        throw new ConflictException(
          'Wait for the app to finish starting before changing its network policy.',
        );
    }
    return this.applyStoredPolicy(id);
  }

  applyNetworkPolicy(id: string): Promise<AndroidApplication> {
    return this.policyGate.run(id, () => this.applyStoredPolicy(id));
  }

  /**
   * Applies the stored restriction and egress route. A running device whose
   * policy cannot be installed is stopped. The caller holds the policy gate.
   */
  async applyStoredPolicy(id: string) {
    const generation = Date.now();
    const app = await this.reconciler.reconcileById(id);
    const enforced = requiresFirewallPolicy(app);
    if (enforced) {
      this.features.assertEnabled('feature.firewall');
    }
    if (app.status === AndroidApplicationStatus.Running && enforced) {
      await this.runtimeNetwork.reapplyRunningPolicy(app, generation);
    } else {
      await this.runtimeNetwork.reconcilePolicy(app, { generation });
    }
    return this.queries.decorate(app);
  }

  /**
   * Sends a complete snapshot of the stored inventory of every kind of machine
   * and counts the devices in it. When the agent already holds a newer
   * snapshot, reads the inventory again and retries once.
   */
  async reconcileNetworkPolicies() {
    for (let attempt = 1; ; attempt += 1) {
      const startedAt = Date.now();
      const apps = await this.queries.listStoredEntities({});
      try {
        await this.networkPolicy.reconcile(startedAt);
        return { reconciled: apps.length };
      } catch (error) {
        if (
          attempt > 1 ||
          !(error instanceof FirewallReconciliationSupersededError)
        )
          throw error;
      }
    }
  }
}
