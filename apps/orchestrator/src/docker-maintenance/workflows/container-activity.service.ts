import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { getErrorMessage } from '../../common/error-message';
import { reportToWeb } from '../../common/report-to-web';

interface ContainerEvent {
  outcome: 'succeeded' | 'failed' | 'uncertain';
  containerId: string;
  containerName: string;
  at: string;
}

/** What a workflow did to a container. It never holds a command's arguments or output. */
export interface WorkflowContainerActivity extends ContainerEvent {
  action: 'start' | 'stop' | 'restart' | 'kill' | 'exec';
  exitCode?: number;
  /** Who the workflow belongs to, and so who did it. */
  userId: string;
  workflowName: string;
  runId: string;
}

/** An update that nobody asked for at that moment. */
interface AutomaticUpdateActivity extends ContainerEvent {
  action: 'update';
  hostId: string;
  /** The scheduled task that did it. */
  taskName: string;
  /** Whether the old container is back. */
  result: 'updated' | 'rolled-back' | 'failed' | 'uncertain';
}

export type ContainerActivity =
  WorkflowContainerActivity | AutomaticUpdateActivity;

/** Tells web what workflows and scheduled tasks did to containers, for its activity log. Best effort: nobody waits for it. */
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
