import { Inject, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { MetricsModule } from '../metrics/metrics.module';
import {
  RAW_ROUTES,
  type RawRoutes,
} from '../raw-routes/contracts/raw-routes.port';
import { RawRoutesModule } from '../raw-routes/raw-routes.module';
import { AgentAuthorityService } from './agent-authority.service';
import { HOST_AGENTS } from './contracts/host-agents.port';
import { HostAgentMetrics } from './host-agent-metrics';
import { registerHostAgentWebSocket } from './host-agent-websocket';
import { HostAgentsService } from './host-agents.service';
import { AgentAuthority } from './persistence/agent-authority.entity';
import { HostAgent } from './persistence/host-agent.entity';
import { HostAgentsRepository } from './persistence/host-agents.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([AgentAuthority, HostAgent]),
    FeatureFlagsModule,
    MetricsModule,
    RawRoutesModule,
  ],
  providers: [
    AgentAuthorityService,
    HostAgentMetrics,
    HostAgentsRepository,
    HostAgentsService,
    { provide: HOST_AGENTS, useExisting: HostAgentsService },
  ],
  exports: [HOST_AGENTS],
})
export class HostAgentsModule {
  constructor(
    @Inject(RAW_ROUTES) routes: RawRoutes[],
    agents: HostAgentsService,
  ) {
    routes.push((fastify) => registerHostAgentWebSocket(fastify, agents));
  }
}
