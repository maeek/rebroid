import { Global, Module } from '@nestjs/common';
import { HealthContributionsModule } from '../health/health-contributions.module';
import { SettingsModule } from '../settings/settings.module';
import { HOST_DISK, HOST_DISK_SETTINGS } from './contracts/host-disk.port';
import { HostDiskHealthContribution } from './host-disk-health.contribution';
import { HostDiskService } from './host-disk.service';

/** Global so every module that admits work which fills the server's disk can ask for room. */
@Global()
@Module({
  imports: [HealthContributionsModule, SettingsModule],
  providers: [
    HostDiskService,
    HostDiskHealthContribution,
    { provide: HOST_DISK, useExisting: HostDiskService },
    { provide: HOST_DISK_SETTINGS, useExisting: HostDiskService },
  ],
  exports: [HOST_DISK, HOST_DISK_SETTINGS],
})
export class HostDiskModule {}
