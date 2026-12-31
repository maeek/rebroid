import { Inject, Injectable } from '@nestjs/common';
import {
  DOCKER_PLATFORM_PRUNE,
  type DockerPlatformPrunePort,
} from '../../../docker/contracts/docker-platform-prune.port';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { cleanUpReport, reportBuildCache } from './clean-up-report';

const pruneImagesAction = 'prune_images';
const pruneContainersAction = 'prune_containers';
const pruneNetworksAction = 'prune_networks';
const pruneVolumesAction = 'prune_volumes';
const pruneBuildCacheAction = 'prune_build_cache';
const pruneAllAction = 'prune_all';

/** What counts as unused is chosen on the clean-up page, once for all of these tasks. */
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
        'Remove unused Docker images, following the clean-up settings. Images that Rebroid built or its machines start from are kept.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: (_payload, { job }) => prune.pruneImages(cleanUpReport(job)),
      predefined: [
        {
          key: 'prune-docker-images',
          name: 'Prune Docker images',
          enabled: true,
          cronExpression: '0 3 * * *',
          payload: null,
        },
      ],
    });
    registry.register({
      type: pruneContainersAction,
      label: 'Prune containers',
      description:
        'Remove stopped Docker containers outside Rebroid, following the clean-up settings.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: (_payload, { job }) => prune.pruneContainers(cleanUpReport(job)),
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
      description:
        'Remove unused Docker networks outside Rebroid, following the clean-up settings.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: (_payload, { job }) => prune.pruneNetworks(cleanUpReport(job)),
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
      description: 'Remove unused anonymous Docker volumes outside Rebroid.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: (_payload, { job }) => prune.pruneVolumes(cleanUpReport(job)),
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
      type: pruneBuildCacheAction,
      label: 'Prune build cache',
      description:
        'Remove the image build cache, following the clean-up settings. The next builds take longer.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: async (_payload, { job }) =>
        reportBuildCache(job, await prune.pruneBuildCache()),
      predefined: [
        {
          key: 'prune-build-cache',
          name: 'Prune build cache',
          enabled: false,
          cronExpression: '0 5 * * 6',
          payload: null,
        },
      ],
    });
    registry.register({
      type: pruneAllAction,
      label: 'Full cleanup',
      description:
        'Remove everything unused outside Rebroid that the clean-up settings include.',
      capability: 'feature.docker',
      featureFlag: 'feature.docker',
      run: async (_payload, { job }) => {
        const { buildCacheBytes } = await prune.pruneAll(
          undefined,
          cleanUpReport(job),
        );
        reportBuildCache(job, buildCacheBytes);
      },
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
