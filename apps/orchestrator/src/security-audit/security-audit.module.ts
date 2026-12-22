import { Module } from '@nestjs/common';
import { DockerModule } from '../docker/docker.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HostKernelProbe } from './host-kernel-probe';
import { SecurityAuditContributionsModule } from './security-audit-contributions.module';
import { SecurityAuditController } from './security-audit.controller';
import { SecurityAuditService } from './security-audit.service';

@Module({
  imports: [DockerModule, FeatureFlagsModule, SecurityAuditContributionsModule],
  controllers: [SecurityAuditController],
  providers: [HostKernelProbe, SecurityAuditService],
})
export class SecurityAuditModule {}
