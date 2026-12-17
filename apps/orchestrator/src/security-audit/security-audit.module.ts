import { Module } from '@nestjs/common';
import { AppConfigModule } from '../config/app-config.module';
import { DockerModule } from '../docker/docker.module';
import { SettingsModule } from '../settings/settings.module';
import { HostKernelProbe } from './host-kernel-probe';
import { SecurityAuditController } from './security-audit.controller';
import { SecurityAuditService } from './security-audit.service';

@Module({
  imports: [AppConfigModule, DockerModule, SettingsModule],
  controllers: [SecurityAuditController],
  providers: [HostKernelProbe, SecurityAuditService],
})
export class SecurityAuditModule {}
