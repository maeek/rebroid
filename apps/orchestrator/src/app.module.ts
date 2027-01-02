import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AlertsModule } from './alerts/alerts.module';
import { AndroidAppsModule } from './android-apps/android-apps.module';
import { ApkModule } from './apk/apk.module';
import { BackupsModule } from './backups/backups.module';
import { BrowserEventsModule } from './browser-events/browser-events.module';
import { AutomationsModule } from './automations/automations.module';
import { ContainerImagesModule } from './container-images/container-images.module';
import { ContainerWorkspacesModule } from './container-workspaces/container-workspaces.module';
import { AppConfigModule } from './config/app-config.module';
import { DatabaseModule } from './database/database.module';
import { DockerModule } from './docker/docker.module';
import { DockerMaintenanceModule } from './docker-maintenance/docker-maintenance.module';
import { EgressGatewaysModule } from './egress-gateways/egress-gateways.module';
import { HealthModule } from './health/health.module';
import { LibvirtModule } from './libvirt/libvirt.module';
import { LoggingModule } from './logging/logging.module';
import { ServiceLogsModule } from './logging/service-logs.module';
import { HostDiskModule } from './host-disk/host-disk.module';
import { InstanceAdmissionModule } from './instance-admission/instance-admission.module';
import { MetricsModule } from './metrics/metrics.module';
import { NetworkPolicyModule } from './network-policy/network-policy.module';
import { ReleaseCheckModule } from './release-check/release-check.module';
import { RemoteDesktopsModule } from './remote-desktops/remote-desktops.module';
import { SavedSignInsModule } from './saved-sign-ins/saved-sign-ins.module';
import { ScheduledTasksModule } from './scheduled-tasks/scheduled-tasks.module';
import { SecurityModule } from './security/security.module';
import { SecurityAuditModule } from './security-audit/security-audit.module';
import { SettingsModule } from './settings/settings.module';
import { StreamRelayModule } from './stream-relay/stream-relay.module';
import { HostMetricsModule } from './host-metrics/host-metrics.module';
import { StorageModule } from './storage/storage.module';
import { SystemResourcesModule } from './system-resources/system-resources.module';
import { VirtualMachinesModule } from './virtual-machines/virtual-machines.module';
import { ZonesModule } from './zones/zones.module';
import { FeatureFlagsModule } from './feature-flags/feature-flags.module';

@Module({
  imports: [
    AppConfigModule,
    DatabaseModule,
    InstanceAdmissionModule,
    ScheduleModule.forRoot(),
    DockerModule,
    NetworkPolicyModule,
    EgressGatewaysModule,
    ApkModule,
    AndroidAppsModule,
    AutomationsModule,
    BackupsModule,
    VirtualMachinesModule,
    SavedSignInsModule,
    ContainerWorkspacesModule,
    RemoteDesktopsModule,
    BrowserEventsModule,
    ContainerImagesModule,
    DockerMaintenanceModule,
    ScheduledTasksModule,
    SettingsModule,
    FeatureFlagsModule,
    HostMetricsModule,
    AlertsModule,
    StorageModule,
    SystemResourcesModule,
    HealthModule,
    HostDiskModule,
    LoggingModule,
    ServiceLogsModule,
    MetricsModule,
    ReleaseCheckModule,
    SecurityModule,
    SecurityAuditModule,
    StreamRelayModule,
    LibvirtModule,
    ZonesModule,
  ],
})
export class AppModule {}
