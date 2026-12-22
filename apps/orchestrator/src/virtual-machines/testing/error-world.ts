import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  LIBVIRT_MACHINE_DEFINITION,
  LIBVIRT_MACHINE_INSIGHTS,
  LIBVIRT_MACHINE_TUNING,
  LibvirtAdapterError,
  type LibvirtErrorKind,
  MachineTuningInputError,
} from '@rebroid/libvirt-adapter/contracts';
import { InMemoryLibvirt, seedHosts } from '@rebroid/libvirt-adapter/testing';
import { MachineDefinitionController } from '../controllers/machine-definition.controller';
import { MachineProvisioningController } from '../controllers/machine-provisioning.controller';
import { MachineSnapshotsController } from '../controllers/machine-snapshots.controller';
import { MachineStorageController } from '../controllers/machine-storage.controller';
import { MachineTemplatesController } from '../controllers/machine-templates.controller';
import { MachineTuningController } from '../controllers/machine-tuning.controller';
import { MachinesController } from '../controllers/machines.controller';
import { MachineDefinitionService } from '../definition/machine-definition.service';
import { InventoryReadModel } from '../inventory/inventory-read-model.service';
import { VirtualMachineLifecycleService } from '../lifecycle/virtual-machine-lifecycle.service';
import { MachineMetadataService } from '../metadata/machine-metadata.service';
import { MachineTemplateRepository } from '../persistence/machine-template.repository';
import { MachineProvisioningService } from '../provisioning/machine-provisioning.service';
import { MachineTemplatesService } from '../provisioning/machine-templates.service';
import { lifecycleMachines, openLifecycleWorld } from './lifecycle-world';
import { MachineTuningService } from '../tuning/machine-tuning.service';

/** The machine the error spec asks for: running, on host a. */
export const errorMachine = lifecycleMachines.web;

/**
 * The controllers and services that make the domain's error answers, over the
 * in-memory libvirt. The spec that reads the answers is in `platform`, because
 * that module owns the error envelope.
 */
export const openErrorWorld = async () => {
  const fake = new InMemoryLibvirt(
    seedHosts(['a', 'b']).map((seed, index) => ({
      id: ['a', 'b'][index],
      seed,
    })),
  );
  const world = await openLifecycleWorld(fake);
  const module = await Test.createTestingModule({
    controllers: [
      MachineDefinitionController,
      MachineProvisioningController,
      MachineSnapshotsController,
      MachineStorageController,
      MachineTemplatesController,
      MachineTuningController,
      MachinesController,
    ],
    providers: [
      MachineDefinitionService,
      MachineProvisioningService,
      MachineTemplatesService,
      MachineTuningService,
      { provide: ConfigService, useValue: new ConfigService({}) },
      { provide: InventoryReadModel, useValue: world.model },
      { provide: MachineMetadataService, useValue: world.metadata },
      { provide: VirtualMachineLifecycleService, useValue: world.lifecycle },
      { provide: LIBVIRT_MACHINE_DEFINITION, useValue: fake.definitionPort },
      { provide: LIBVIRT_MACHINE_INSIGHTS, useValue: fake.insightsPort },
      {
        provide: LIBVIRT_MACHINE_TUNING,
        useValue: {
          setVcpus: () => Promise.resolve(),
          pinVcpu: () =>
            Promise.reject(
              new MachineTuningInputError(
                'cpus_out_of_range',
                'cpus',
                'Host CPU 9 does not exist.',
              ),
            ),
        },
      },
      {
        provide: MachineTemplateRepository,
        useValue: { list: () => Promise.resolve([]) },
      },
    ],
  })
    .useMocker(() => ({}))
    .compile();

  return {
    module,
    /** Makes the next read of a machine fail, and returns the message of the failure. */
    failNextRead: (kind: LibvirtErrorKind) => {
      const error = new LibvirtAdapterError(kind);
      fake.failNext('getMachine', error);
      return error.message;
    },
    close: () => world.close(),
  };
};
