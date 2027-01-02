import { Inject, Injectable } from '@nestjs/common';
import { DOCKER_FEATURE } from '../../../feature-flags/feature-flag.registry';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../../scheduled-tasks/contracts/scheduled-task-actions.port';
import {
  checkImageUpdatesKind,
  DockerImageUpdateService,
} from './docker-image-update.service';

@Injectable()
export class ImageUpdatesScheduledTaskAction {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    updates: DockerImageUpdateService,
  ) {
    registry.register({
      type: checkImageUpdatesKind,
      label: 'Check for image updates',
      description:
        'Ask the registries of every image on every Docker host whether there is a newer version. Nothing is downloaded, and no container is stopped, restarted or updated.',
      capability: DOCKER_FEATURE,
      featureFlag: DOCKER_FEATURE,
      runsOn: 'docker-hosts',
      keepsOwnJobs: true,
      run: (_payload, { taskName, startedByUserId }) =>
        updates.checkEverywhere({ taskName, startedByUserId }),
      runAfterStart: true,
      waitsForSetup: true,
      predefined: [
        {
          key: 'check-image-updates',
          name: 'Check for image updates',
          // It only looks, and asks the registries that the images came from.
          enabled: true,
          cronExpression: '0 */6 * * *',
          payload: null,
        },
      ],
    });
  }
}
