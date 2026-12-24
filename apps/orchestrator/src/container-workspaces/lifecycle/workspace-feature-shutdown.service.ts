import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import type { FeatureShutdownImpactItem } from '../../feature-flags/contracts/feature-shutdown-handler';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { ContainerWorkspacesService } from './container-workspaces.service';
import { WorkspaceStatus } from './workspace-status';

/** A workspace whose container or network may still exist. */
const holdsRuntime = (row: ContainerWorkspace) =>
  row.desiredState === 'running' ||
  row.containerId !== null ||
  row.reservation !== null;

/**
 * Stops the workspaces after the feature is turned off and removes their
 * containers and networks. The workspaces and their home volumes stay.
 */
@Injectable()
export class WorkspaceFeatureShutdownService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(WorkspaceFeatureShutdownService.name);
  private unregister?: () => void;

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly rows: ContainerWorkspacesRepository,
    private readonly workspaces: ContainerWorkspacesService,
    private readonly status: WorkspaceStatus,
  ) {}

  onModuleInit() {
    this.unregister = this.features.registerShutdownHandler({
      feature: CONTAINER_WORKSPACES_FEATURE,
      impact: () => this.impact(),
      teardown: (revision, signal) => this.teardown(revision, signal),
    });
  }

  onModuleDestroy() {
    this.unregister?.();
  }

  async impact(): Promise<FeatureShutdownImpactItem[]> {
    return [
      { kind: 'container-workspace', count: await this.rows.countRunning() },
    ];
  }

  /** Tries every workspace before it reports that one could not be stopped. */
  async teardown(revision: number, signal: AbortSignal) {
    this.logger.log(
      `Turning container workspaces off for feature revision ${revision}.`,
    );
    let problem: object | undefined;
    for (const row of await this.rows.list()) {
      signal.throwIfAborted();
      if (!holdsRuntime(row) && !this.status.operation(row.id)) continue;
      if (await this.workspaces.shutDown(row.id)) continue;
      problem ??=
        this.status.problem(row.id) ??
        errorBody('unavailable', 'A container workspace could not be stopped.');
    }
    if (problem) throw new ServiceUnavailableException(problem);
  }
}
