import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getErrorMessage } from '../../common/error-message';
import { reportToWeb } from '../../common/report-to-web';
import type { WorkloadContainerAction } from '../../docker/contracts/docker-workload-containers.port';

/** What a workflow did to a container. It never holds a command's arguments or output. */
export interface ContainerActivity {
  action: WorkloadContainerAction | 'exec';
  outcome: 'succeeded' | 'failed' | 'uncertain';
  exitCode?: number;
  /** The Docker host behind an agent. Without one it is Rebroid's own. */
  hostId?: string;
  containerId: string;
  containerName: string;
  /** Who the workflow belongs to, and so who did it. */
  userId: string;
  workflowName: string;
  runId: string;
  at: string;
}

/** Tells web what workflows did to containers, for its activity log. Best effort: no step waits for it. */
@Injectable()
export class ContainerActivityService {
  private readonly logger = new Logger(ContainerActivityService.name);

  constructor(private readonly config: ConfigService) {}

  report(activity: ContainerActivity) {
    void reportToWeb(
      this.config,
      '/api/internal/docker/activity',
      activity,
    ).catch((error: unknown) => {
      this.logger.warn(
        `Could not report ${activity.action} of container ${activity.containerId.slice(0, 12)} to web: ${getErrorMessage(error)}`,
      );
    });
  }
}
