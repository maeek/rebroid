import { Inject, Injectable } from '@nestjs/common';
import {
  SAVED_SIGN_INS,
  type SavedSignInsPort,
} from '../../saved-sign-ins/contracts/saved-sign-ins.port';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { VIRTUAL_MACHINES_FEATURE } from '../../feature-flags/feature-flag.registry';
import { rdpSignInIdOf } from '../console/rdp/rdp-access.service';
import { MachineMetadataService } from './machine-metadata.service';

const cleanOrphanedMachineMetadataAction = 'clean_orphaned_vm_metadata';

@Injectable()
export class VirtualMachinesScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    metadata: MachineMetadataService,
    @Inject(SAVED_SIGN_INS) signIns: SavedSignInsPort,
  ) {
    registry.register({
      type: cleanOrphanedMachineMetadataAction,
      label: 'Clean orphaned virtual machine records',
      description:
        'Delete the owner, tags, note and linked remote desktops of virtual machines that no host has shown for the grace period. Time during which a host is unreachable or removed does not count.',
      capability: VIRTUAL_MACHINES_FEATURE,
      featureFlag: VIRTUAL_MACHINES_FEATURE,
      run: async () => {
        const { deleted, connectionIds } = await metadata.sweep();
        // Which saved sign-in an account chose for them would stay for ever.
        const ids = [...deleted.map(rdpSignInIdOf), ...connectionIds];
        if (ids.length > 0) await signIns.forget(ids);
        return { deleted: deleted.length };
      },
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
