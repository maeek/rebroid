import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { MetricsModule } from '../metrics/metrics.module';
import { HostConnectionHooks } from './connection/host-connection-hooks';
import {
  defaultHostTransports,
  LIBVIRT_HOST_TRANSPORTS,
} from './connection/host-transport';
import { LibvirtMetrics } from './connection/libvirt-metrics';
import { LIBVIRT_HOSTS } from './contracts/libvirt-hosts.port';
import { LIBVIRT_INVENTORY_EVENTS } from './contracts/libvirt-inventory-events.port';
import { LibvirtInventoryEvents } from './events/libvirt-inventory-events.service';
import { LibvirtHostRegistry } from './hosts/libvirt-host-registry.service';
import { LibvirtPersistenceModule } from './persistence/libvirt-persistence.module';

/**
 * The adapter between Rebroid and libvirt hosts. Other modules use `LIBVIRT_HOSTS`
 * and the contracts folder; everything else here is internal.
 */
@Module({
  imports: [FeatureFlagsModule, MetricsModule, LibvirtPersistenceModule],
  providers: [
    HostConnectionHooks,
    LibvirtMetrics,
    LibvirtHostRegistry,
    { provide: LIBVIRT_HOSTS, useExisting: LibvirtHostRegistry },
    LibvirtInventoryEvents,
    { provide: LIBVIRT_INVENTORY_EVENTS, useExisting: LibvirtInventoryEvents },
    {
      provide: LIBVIRT_HOST_TRANSPORTS,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        defaultHostTransports(
          config.getOrThrow<string>('app.libvirt.socketDir'),
        ),
    },
  ],
  exports: [LIBVIRT_HOSTS, LIBVIRT_INVENTORY_EVENTS],
})
export class LibvirtModule {}
