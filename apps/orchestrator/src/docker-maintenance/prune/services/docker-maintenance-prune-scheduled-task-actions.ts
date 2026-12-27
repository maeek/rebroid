import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  DOCKER_PLATFORM_PRUNE,
  type DockerPlatformPrunePort,
} from '../../../docker/contracts/docker-platform-prune.port';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../../scheduled-tasks/contracts/scheduled-task-actions.port';

const pruneImagesAction = 'prune_images';
const pruneContainersAction = 'prune_containers';
const pruneNetworksAction = 'prune_networks';
const pruneVolumesAction = 'prune_volumes';
const pruneAllAction = 'prune_all';

const danglingOnly = (payload: Record<string, unknown> | null | undefined) => {
  const value = payload?.danglingOnly ?? true;
  if (typeof value !== 'boolean')
    throw new BadRequestException('danglingOnly must be a boolean.');
  return value;
};

@Injectable()
export class DockerMaintenancePruneScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    @Inject(DOCKER_PLATFORM_PRUNE) prune: DockerPlatformPrunePort,
  ) {
    registry.register({
      type: pruneImagesAction,
      label: 'Prune images',
      description:
        'Remove dangling Docker images that no container uses. Images that Rebroid built or its containers start from are kept.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      normalizePayload: (payload) => ({ danglingOnly: danglingOnly(payload) }),
      run: (payload) => prune.pruneImages(danglingOnly(payload)),
      predefined: [
        {
          key: 'prune-docker-images',
          name: 'Prune Docker images',
          enabled: true,
          cronExpression: '0 3 * * *',
          payload: { danglingOnly: true },
        },
      ],
    });
    registry.register({
      type: pruneContainersAction,
      label: 'Prune containers',
      description: 'Remove stopped Docker containers outside Rebroid.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: () => prune.pruneContainers(),
      predefined: [
        {
          key: 'prune-stopped-containers',
          name: 'Prune stopped containers',
          enabled: false,
          cronExpression: '0 4 * * 6',
          payload: null,
        },
      ],
    });
    registry.register({
      type: pruneNetworksAction,
      label: 'Prune networks',
      description: 'Remove unused Docker networks outside Rebroid.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: () => prune.pruneNetworks(),
      predefined: [
        {
          key: 'prune-unused-networks',
          name: 'Prune unused networks',
          enabled: false,
          cronExpression: '30 4 * * 6',
          payload: null,
        },
      ],
    });
    registry.register({
      type: pruneVolumesAction,
      label: 'Prune volumes',
      description: 'Remove unused unnamed Docker volumes outside Rebroid.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: () => prune.pruneVolumes(),
      predefined: [
        {
          key: 'prune-unused-volumes',
          name: 'Prune unused volumes',
          enabled: false,
          cronExpression: '0 5 1 * *',
          payload: null,
        },
      ],
    });
    registry.register({
      type: pruneAllAction,
      label: 'Full cleanup',
      description:
        'Remove stopped containers, unused networks, dangling images and unused unnamed volumes outside Rebroid.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: () => prune.pruneAll(),
      predefined: [
        {
          key: 'full-docker-cleanup',
          name: 'Full Docker cleanup',
          enabled: false,
          cronExpression: '0 5 1 * *',
          payload: null,
        },
      ],
    });
  }
}
