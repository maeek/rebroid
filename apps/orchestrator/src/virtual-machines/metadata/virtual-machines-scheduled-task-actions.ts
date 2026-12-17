import { Inject, Injectable } from '@nestjs/common';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { MachineMetadataService } from './machine-metadata.service';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';

const cleanOrphanedMachineMetadataAction = 'clean_orphaned_vm_metadata';

@Injectable()
export class VirtualMachinesScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    metadata: MachineMetadataService,
  ) {
    registry.register({
      type: cleanOrphanedMachineMetadataAction,
      label: 'Clean orphaned virtual machine records',
      description:
        'Delete the owner, tags and note of virtual machines that no host has shown for the grace period. Time while a host is unreachable or removed does not count.',
      featureFlag: VIRTUAL_MACHINES_FEATURE,
      run: () => metadata.sweep(),
      predefined: [
        {
          key: 'clean-orphaned-vm-metadata',
          name: 'Virtual machine record cleanup',
          enabled: true,
          cronExpression: '45 3 * * *',
          payload: null,
        },
      ],
    });
  }
}
