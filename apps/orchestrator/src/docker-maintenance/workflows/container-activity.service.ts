import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { orchestratorSecretHeader } from '@rebroid/core/access/headers';
import { getErrorMessage } from '../../common/error-message';

/** What a workflow did to a container. It never holds a command's arguments or output. */
export interface ContainerActivity {
  action: 'start' | 'stop' | 'restart' | 'kill' | 'exec';
  outcome: 'succeeded' | 'failed' | 'uncertain';
  exitCode?: number;
  containerId: string;
  containerName: string;
  /** Who the workflow belongs to, and so who did it. */
  userId: string;
  workflowName: string;
  runId: string;
  at: string;
}

const webActivityTimeoutMs = 5_000;

/** Tells web what workflows did to containers, for its activity log. Best effort: no step waits for it. */
@Injectable()
export class ContainerActivityService {
  private readonly logger = new Logger(ContainerActivityService.name);

  constructor(private readonly config: ConfigService) {}

  report(activity: ContainerActivity) {
    void this.send(activity).catch((error: unknown) => {
      this.logger.warn(
        `Could not report ${activity.action} of container ${activity.containerId.slice(0, 12)} to web: ${getErrorMessage(error)}`,
      );
    });
  }

  private async send(activity: ContainerActivity) {
    const base = this.config.get<string>('app.webInternalUrl');
    const secret = this.config.get<string>('app.sharedSecret');
    if (!base || !secret) return;
    const response = await fetch(
      new URL('/api/internal/docker/activity', base),
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [orchestratorSecretHeader]: secret,
        },
        body: JSON.stringify(activity),
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(webActivityTimeoutMs),
      },
    );
    await response.body?.cancel();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  }
}
