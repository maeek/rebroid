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
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ApplicationCommandResultDto } from '../../common/dto/application-command-result.dto';
import { UpdateNetworkPolicyDto } from '../dto/update-network-policy.dto';
import { AndroidAppsNetworkPolicyService } from '../services/android-apps-network-policy.service';
import { RequiresFeature } from '../../../feature-flags/feature-flags.guard';
import { allowBroadEgressHeader } from '@rebroid/core/access/headers';
import { AndroidAppsQueryService } from '../../common/services/android-apps-query.service';
import {
  DeviceEgressRouteDto,
  UpdateEgressRouteDto,
} from '../dto/update-egress-route.dto';
import { AndroidAppsEgressRouteService } from '../services/android-apps-egress-route.service';

@ApiTags('network-policies')
@Controller()
export class AndroidAppsNetworkController {
  constructor(
    private readonly network: AndroidAppsNetworkPolicyService,
    private readonly egressRoutes: AndroidAppsEgressRouteService,
    private readonly queries: AndroidAppsQueryService,
  ) {}

  @Post('network-policies/reconcile')
  @RequiresFeature('feature.firewall')
  @ApiOperation({
    summary:
      'Rebuild firewall agent rules from stored applications and prune stale rules.',
  })
  reconcileNetworkPolicies() {
    return this.network.reconcileNetworkPolicies();
  }

  @RequiresFeature('feature.android')
  @Patch('devices/:id/network-policy')
  @ApiHeader({
    name: allowBroadEgressHeader,
    required: false,
    schema: { type: 'string', enum: ['true', 'false'], default: 'false' },
    description:
      'Internet egress permission supplied by the authenticated web service.',
  })
  @ApiOperation({
    summary: 'Update and reconcile the app container egress allowlist.',
  })
  @ApiOkResponse({ type: ApplicationCommandResultDto })
  async updateNetworkPolicy(
    @Param('id') id: string,
    @Body() dto: UpdateNetworkPolicyDto,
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

  @RequiresFeature('feature.android')
  @Post('devices/:id/network-policy/apply')
  @ApiOperation({
    summary:
      'Re-apply the stored network policy without restarting the container.',
  })
  @ApiOkResponse({ type: ApplicationCommandResultDto })
  async applyNetworkPolicy(@Param('id') id: string) {
    return ApplicationCommandResultDto.fromEntity(
      await this.network.applyNetworkPolicy(id),
    );
  }

  @Put('devices/:id/egress-route')
  @ApiOperation({
    summary:
      'Route a managed device through an egress gateway, or send it Direct. Applies immediately to a running device.',
    description:
      'The web service checks the egress gateway permissions. The orchestrator checks that both the Firewall and Egress gateways features are on when assigning a gateway.',
  })
  @ApiOkResponse({ type: DeviceEgressRouteDto })
  @ApiBadRequestResponse({ description: 'The gateway does not exist.' })
  @ApiConflictResponse({
    description:
      'A feature is off, or the device is starting or has another policy change in progress.',
  })
  async setEgressRoute(
    @Param('id') id: string,
    @Body() dto: UpdateEgressRouteDto,
  ): Promise<DeviceEgressRouteDto> {
    const app = await this.egressRoutes.setEgressRoute(id, dto.gatewayId);
    const [routed] = await this.queries.withEgressRoutes([app]);
    return DeviceEgressRouteDto.fromEntity(this.queries.decorate(routed));
  }
}
