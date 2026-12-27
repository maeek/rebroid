import { Inject, Injectable } from '@nestjs/common';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../scheduled-tasks/contracts/scheduled-task-actions.port';
import {
  cutoffDaysAgo,
  withRetention,
} from '../../scheduled-tasks/contracts/scheduled-task-retention-payload';
import {
  CONTAINER_IMAGE_BUILD_MAINTENANCE,
  type ContainerImageBuildMaintenancePort,
} from '../contracts/container-image-build-maintenance.port';

const cleanInterruptedImageBuildsAction = 'clean_interrupted_image_builds';
const cleanImageBuildHistoryAction = 'clean_image_build_history';

@Injectable()
export class ContainerImagesScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    @Inject(CONTAINER_IMAGE_BUILD_MAINTENANCE)
    builds: ContainerImageBuildMaintenancePort,
  ) {
    registry.register({
      type: cleanInterruptedImageBuildsAction,
      label: 'Clean interrupted image builds',
      description:
        'Remove GApps build staging files older than 24 hours when the build is no longer active.',
      capability: 'feature.image-builder',
      run: () => builds.cleanInterruptedBuilds(),
      predefined: [
        {
          key: 'clean-interrupted-image-builds',
          name: 'Clean interrupted image builds',
          enabled: true,
          cronExpression: '15 2 * * *',
          payload: null,
        },
      ],
    });
    registry.register({
      type: cleanImageBuildHistoryAction,
      label: 'Image build history retention',
      description:
        'Remove old completed image builds and their logs while keeping the latest completed build for each target image.',
      capability: 'feature.image-builder',
      ...withRetention(30, (days) =>
        builds.pruneBuildHistory(cutoffDaysAgo(days)),
      ),
      predefined: [
        {
          key: 'clean-image-build-history',
          name: 'Image build history retention',
          enabled: true,
          cronExpression: '45 2 * * *',
          payload: { retentionDays: 30 },
        },
      ],
    });
  }
}
