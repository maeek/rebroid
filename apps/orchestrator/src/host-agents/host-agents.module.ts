import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MetricsModule } from '../metrics/metrics.module';
import { AgentAuthorityService } from './agent-authority.service';
import { HOST_AGENTS } from './contracts/host-agents.port';
import { HostAgentMetrics } from './host-agent-metrics';
import { HostAgentsService } from './host-agents.service';
import { AgentAuthority } from './persistence/agent-authority.entity';
import { HostAgent } from './persistence/host-agent.entity';
import { HostAgentsRepository } from './persistence/host-agents.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([AgentAuthority, HostAgent]),
    MetricsModule,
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
export class HostAgentsModule {}
