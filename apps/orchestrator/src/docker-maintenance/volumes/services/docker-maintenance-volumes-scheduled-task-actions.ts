import { Inject, Injectable } from '@nestjs/common';
import {
  DOCKER_VOLUME_SIZES,
  type DockerVolumeSizesPort,
} from '../../../docker/contracts/docker-volume-sizes.port';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { DockerHostTasksService } from '../../hosts/docker-host-tasks.service';

const measureVolumeSizesAction = 'measure_volume_sizes';

@Injectable()
export class DockerMaintenanceVolumesScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    @Inject(DOCKER_VOLUME_SIZES) volumeSizes: DockerVolumeSizesPort,
    hostTasks: DockerHostTasksService,
  ) {
    registry.register({
      type: measureVolumeSizesAction,
      label: 'Measure Docker volume sizes',
      description:
        'Measure how much space every Docker volume uses, one batch at a time. Reads every file, so schedule it when the host is quiet.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      ...hostTasks.action({
        kind: measureVolumeSizesAction,
        // It keeps the disks of a host busy, so an administrator chooses more.
        defaultHosts: 'own',
        run: async (hostId, job) => {
          const { measured } = await volumeSizes
            .of(hostId)
            .measureAllVolumeSizes();
          job.line(
            measured === 1
              ? 'Measured 1 volume.'
              : `Measured ${measured} volumes.`,
            'success',
          );
        },
        work: 'measure the volumes of',
      }),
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
