import {
  Body,
  Controller,
  Headers,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import {
  updateAndroidDeviceEgressRouteSchema,
  updateAndroidDeviceNetworkPolicySchema,
  type AndroidDeviceEgressRoute,
  type NetworkPolicyReconciliation,
  type UpdateAndroidDeviceEgressRoute,
  type UpdateAndroidDeviceNetworkPolicy,
} from '@rebroid/core/contracts/android-devices';
import { ApplicationCommandResultDto } from '../../common/dto/application-command-result.dto';
import { AndroidAppsNetworkPolicyService } from '../services/android-apps-network-policy.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';
import { allowBroadEgressHeader } from '@rebroid/core/access/headers';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import { DeviceEgressRouteDto } from '../dto/update-egress-route.dto';
import { AndroidAppsEgressRouteService } from '../services/android-apps-egress-route.service';

@Controller()
export class AndroidAppsNetworkController {
  constructor(
    private readonly network: AndroidAppsNetworkPolicyService,
    private readonly egressRoutes: AndroidAppsEgressRouteService,
    private readonly queries: AndroidAppsQueryService,
  ) {}

  @Post('network-policies/reconcile')
  @RequiresFeature('feature.firewall')
  reconcileNetworkPolicies(): Promise<NetworkPolicyReconciliation> {
    return this.network.reconcileNetworkPolicies();
  }

  @RequiresFeature('feature.android')
  @Patch('devices/:id/network-policy')
  async updateNetworkPolicy(
    @Param('id') id: string,
    @Body({ schema: updateAndroidDeviceNetworkPolicySchema })
    dto: UpdateAndroidDeviceNetworkPolicy,
    @Headers(allowBroadEgressHeader) allowBroadEgress?: string,
  ) {
    return ApplicationCommandResultDto.fromEntity(
      await this.network.updateNetworkPolicy(
        id,
        dto,
        allowBroadEgress === 'true',
      ),
    );
  }

  /** Re-apply the stored network policy without restarting the container. */
  @RequiresFeature('feature.android')
  @Post('devices/:id/network-policy/apply')
  async applyNetworkPolicy(@Param('id') id: string) {
    return ApplicationCommandResultDto.fromEntity(
      await this.network.applyNetworkPolicy(id),
    );
  }

  /**
   * Route a managed device through an egress gateway, or send it Direct.
   * Applies immediately to a running device.
   */
  @Put('devices/:id/egress-route')
  async setEgressRoute(
    @Param('id') id: string,
    @Body({ schema: updateAndroidDeviceEgressRouteSchema })
    dto: UpdateAndroidDeviceEgressRoute,
  ): Promise<AndroidDeviceEgressRoute> {
    const app = await this.egressRoutes.setEgressRoute(id, dto.gatewayId);
    const [routed] = await this.queries.withEgressRoutes([app]);
    return DeviceEgressRouteDto.fromEntity(this.queries.decorate(routed));
  }
}
