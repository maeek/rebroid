import { Module } from '@nestjs/common';
import { DockerModule } from '../docker/docker.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { FirewallAgentClientModule } from '../network-policy/firewall-agent-client.module';
import { EGRESS_GATEWAYS } from './contracts/egress-gateways.port';
import { EgressGatewaysController } from './controllers/egress-gateways.controller';
import { EgressGatewaysFeatureBlocker } from './egress-gateways-feature-blocker';
import { EgressGatewaysPersistenceModule } from './persistence/egress-gateways-persistence.module';
import { EgressGatewayAttachService } from './services/egress-gateway-attach.service';
import { EgressGatewayAvailabilityService } from './services/egress-gateway-availability.service';
import { EgressGatewayDevicesService } from './services/egress-gateway-devices.service';
import { EgressGatewayEventsService } from './services/egress-gateway-events.service';
import { EgressGatewaySupervisorService } from './services/egress-gateway-supervisor.service';
import { EgressGatewaySweeperService } from './services/egress-gateway-sweeper.service';
import { EgressGatewaysService } from './services/egress-gateways.service';

/** Egress gateways: VPN containers that routed devices reach the internet through. Use `EGRESS_GATEWAYS`. */
@Module({
  imports: [
    EgressGatewaysPersistenceModule,
    FeatureFlagsModule,
    DockerModule,
    FirewallAgentClientModule,
  ],
  controllers: [EgressGatewaysController],
  providers: [
    EgressGatewaysFeatureBlocker,
    EgressGatewayAvailabilityService,
    EgressGatewayDevicesService,
    EgressGatewayEventsService,
    EgressGatewayAttachService,
    EgressGatewaySweeperService,
    EgressGatewaySupervisorService,
    EgressGatewaysService,
    { provide: EGRESS_GATEWAYS, useExisting: EgressGatewaysService },
  ],
  exports: [EGRESS_GATEWAYS],
})
export class EgressGatewaysModule {}
