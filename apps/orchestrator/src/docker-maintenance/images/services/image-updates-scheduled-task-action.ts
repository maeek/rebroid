import { Inject, Injectable } from '@nestjs/common';
import { DOCKER_FEATURE } from '../../../feature-flags/feature-flag.registry';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { DockerImageUpdateService } from './docker-image-update.service';

@Injectable()
export class ImageUpdatesScheduledTaskAction {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    updates: DockerImageUpdateService,
  ) {
    registry.register({
      type: 'check_image_updates',
      label: 'Check for image updates',
      description:
        'Ask the registries of every image on every Docker host whether there is a newer version. Nothing is downloaded, and no container is stopped, restarted or updated.',
      capability: DOCKER_FEATURE,
      featureFlag: DOCKER_FEATURE,
      run: () => updates.checkEverywhere(),
      runAfterStart: true,
      predefined: [
        {
          key: 'check-image-updates',
          name: 'Check for image updates',
          // Rebroid contacts a registry by itself only when it was asked to.
          enabled: false,
          cronExpression: '0 */6 * * *',
          payload: null,
        },
      ],
    });
  }
}
