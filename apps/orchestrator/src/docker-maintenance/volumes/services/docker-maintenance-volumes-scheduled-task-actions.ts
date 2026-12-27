import { Inject, Injectable } from '@nestjs/common';
import {
  DOCKER_VOLUME_SIZES,
  type DockerVolumeSizesPort,
} from '../../../docker/contracts/docker-volume-sizes.port';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../../scheduled-tasks/contracts/scheduled-task-actions.port';

const measureVolumeSizesAction = 'measure_volume_sizes';

@Injectable()
export class DockerMaintenanceVolumesScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    @Inject(DOCKER_VOLUME_SIZES) volumeSizes: DockerVolumeSizesPort,
  ) {
    registry.register({
      type: measureVolumeSizesAction,
      label: 'Measure Docker volume sizes',
      description:
        'Measure how much space every Docker volume uses, one batch at a time. Reads every file, so schedule it when the host is quiet.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: () => volumeSizes.measureAllVolumeSizes(),
      // Off, because it reads every file and spins up disks.
      predefined: [
        {
          key: 'measure-docker-volume-sizes',
          name: 'Measure Docker volume sizes',
          enabled: false,
          cronExpression: '30 5 * * 0',
          payload: null,
        },
      ],
    });
  }
}
