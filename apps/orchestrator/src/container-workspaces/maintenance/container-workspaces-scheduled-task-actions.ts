import { Inject, Injectable } from '@nestjs/common';
import {
  SCHEDULED_TASK_ACTIONS,
  type ScheduledTaskActionRegistryPort,
} from '../../scheduled-tasks/contracts/scheduled-task-actions.port';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { WorkspaceImageMaintenance } from './workspace-image-maintenance.service';

@Injectable()
export class ContainerWorkspacesScheduledTaskActions {
  constructor(
    @Inject(SCHEDULED_TASK_ACTIONS)
    registry: ScheduledTaskActionRegistryPort,
    images: WorkspaceImageMaintenance,
  ) {
    registry.register({
      type: 'clean_workspace_images',
      label: 'Clean old container images',
      description:
        'Remove images of the built-in apps and desktops that an earlier release of Rebroid downloaded and no container or workspace uses. Images from added registries and your own images are kept.',
      capability: CONTAINER_WORKSPACES_FEATURE,
      featureFlag: CONTAINER_WORKSPACES_FEATURE,
      run: () => images.removeOld(),
      predefined: [
        {
          key: 'clean-old-workspace-images',
          name: 'Clean old container images',
          enabled: true,
          cronExpression: '30 3 * * *',
          payload: null,
        },
      ],
    });
    registry.register({
      type: 'download_workspace_images',
      label: 'Download container images',
      description:
        'Download the images of available workspaces that this server does not have yet, so that the first start does not wait for them. Each can take a few GB of disk space. Images already on this server are not updated.',
      capability: CONTAINER_WORKSPACES_FEATURE,
      featureFlag: CONTAINER_WORKSPACES_FEATURE,
      run: () => images.downloadMissing(),
      predefined: [
        {
          key: 'download-workspace-images',
          name: 'Download container images',
          enabled: false,
          cronExpression: '15 4 * * *',
          payload: null,
        },
      ],
    });
  }
}
