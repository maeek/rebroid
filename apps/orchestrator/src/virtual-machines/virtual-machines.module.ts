import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FeatureFlagsModule } from '../feature-flags/feature-flags.module';
import { HealthContributionsModule } from '../health/health-contributions.module';
import { LibvirtModule } from '../libvirt/libvirt.module';
import { ScheduledTaskActionsModule } from '../scheduled-tasks/scheduled-task-actions.module';
import { MachineOwnersController } from './controllers/machine-owners.controller';
import { HostInventoryController } from './controllers/host-inventory.controller';
import { HostsController } from './controllers/hosts.controller';
import { VirtualMachineEventsController } from './controllers/events.controller';
import { MachinesController } from './controllers/machines.controller';
import { VirtualMachinesHealthContribution } from './hosts/virtual-machines-health.contribution';
import { InventoryReadModel } from './inventory/inventory-read-model.service';
import { MACHINE_OWNERSHIP } from './inventory/machine-ownership';
import { MachineMetadataService } from './metadata/machine-metadata.service';
import { MachineMetadataStore } from './metadata/machine-metadata.store';
import { VirtualMachinesScheduledTaskActions } from './metadata/virtual-machines-scheduled-task-actions';
import { MachineMetadata } from './persistence/machine-metadata.entity';
import { MachineMetadataRepository } from './persistence/machine-metadata.repository';
import { VirtualMachineEventStreamService } from './stream/virtual-machine-event-stream.service';

/** Virtual machines on libvirt hosts, behind `feature.virtual-machines`. */
@Module({
  imports: [
    LibvirtModule,
    HealthContributionsModule,
    FeatureFlagsModule,
    ScheduledTaskActionsModule,
    TypeOrmModule.forFeature([MachineMetadata]),
  ],
  controllers: [
    HostsController,
    MachinesController,
    MachineOwnersController,
    HostInventoryController,
    VirtualMachineEventsController,
  ],
  providers: [
    VirtualMachinesHealthContribution,
    MachineMetadataRepository,
    MachineMetadataStore,
    { provide: MACHINE_OWNERSHIP, useExisting: MachineMetadataStore },
    MachineMetadataService,
    VirtualMachinesScheduledTaskActions,
    InventoryReadModel,
    VirtualMachineEventStreamService,
  ],
})
export class VirtualMachinesModule {}
