import { Inject, Injectable } from '@nestjs/common';
import { DOCKER_FEATURE } from '../../feature-flags/feature-flag.registry';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { AutomaticUpdatesService } from './automatic-updates.service';

@Injectable()
export class AutomaticUpdatesScheduledTaskAction {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    updates: AutomaticUpdatesService,
  ) {
    registry.register({
      type: 'update_containers',
      label: 'Update containers',
      description:
        'Update the containers with automatic updates turned on, one after the other on each host. A container that does not work with its new image gets the old one back.',
      capability: DOCKER_FEATURE,
      featureFlag: DOCKER_FEATURE,
      run: (_payload, { taskName }) => updates.run(taskName),
      predefined: [
        {
          key: 'update-containers',
          name: 'Update containers',
          enabled: true,
          cronExpression: '30 1 * * *',
          payload: null,
        },
      ],
    });
  }
}
