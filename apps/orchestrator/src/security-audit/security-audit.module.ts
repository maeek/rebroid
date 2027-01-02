import { Module } from '@nestjs/common';
import { DockerModule } from '../docker/docker.module';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { SecurityAuditContributionsModule } from './security-audit-contributions.module';
import { SecurityAuditController } from './security-audit.controller';
import { SecurityAuditService } from './security-audit.service';

@Module({
  imports: [DockerModule, FeatureFlagsModule, SecurityAuditContributionsModule],
  controllers: [SecurityAuditController],
  providers: [SecurityAuditService],
})
export class SecurityAuditModule {}
