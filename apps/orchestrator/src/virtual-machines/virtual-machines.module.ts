import { Module } from '@nestjs/common';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HealthContributionsModule } from '../health/health-contributions.module';
import { LibvirtModule } from '../libvirt/libvirt.module';
import { HostInventoryController } from './controllers/host-inventory.controller';
import { HostsController } from './controllers/hosts.controller';
import { VirtualMachineEventsController } from './controllers/events.controller';
import { MachinesController } from './controllers/machines.controller';
import { VirtualMachinesHealthContribution } from './hosts/virtual-machines-health.contribution';
import { InventoryReadModel } from './inventory/inventory-read-model.service';
import {
  MACHINE_OWNERSHIP,
  UnownedMachines,
} from './inventory/machine-ownership';
import { VirtualMachineEventStreamService } from './stream/virtual-machine-event-stream.service';

/** Virtual machines on libvirt hosts, behind `feature.virtual-machines`. */
@Module({
  imports: [LibvirtModule, HealthContributionsModule, FeatureFlagsModule],
  controllers: [
    HostsController,
    MachinesController,
    HostInventoryController,
    VirtualMachineEventsController,
  ],
  providers: [
    VirtualMachinesHealthContribution,
    { provide: MACHINE_OWNERSHIP, useClass: UnownedMachines },
    InventoryReadModel,
    VirtualMachineEventStreamService,
  ],
})
export class VirtualMachinesModule {}
