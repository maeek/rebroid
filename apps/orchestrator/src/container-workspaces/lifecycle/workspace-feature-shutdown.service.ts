import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { errorBody } from '../../common/errors/error-body';
import type {
  FeatureShutdownHandler,
  FeatureShutdownImpactItem,
} from '../../feature-flags/contracts/feature-shutdown-handler';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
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
 * containers and networks. The workspaces and the homes that are kept stay.
 * Also stops those that need the firewall after it is turned off.
 */
@Injectable()
export class WorkspaceFeatureShutdownService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(WorkspaceFeatureShutdownService.name);
  private readonly unregister: (() => void)[] = [];

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly rows: ContainerWorkspacesRepository,
    private readonly workspaces: ContainerWorkspacesService,
    private readonly runtime: WorkspaceRuntimeService,
    private readonly status: WorkspaceStatus,
  ) {}

  onModuleInit() {
    this.register({
      feature: CONTAINER_WORKSPACES_FEATURE,
      impact: () => this.impact(),
      teardown: (revision, signal) => this.teardown(revision, signal),
    });
    this.register({
      feature: 'feature.firewall',
      impact: async () => [
        {
          kind: 'container-workspace',
          count: (await this.behindFirewall()).length,
        },
      ],
      teardown: (_revision, signal) => this.stopUnprotected(signal),
    });
  }

  onModuleDestroy() {
    for (const unregister of this.unregister) unregister();
  }

  async impact(): Promise<FeatureShutdownImpactItem[]> {
    return [
      { kind: 'container-workspace', count: await this.rows.countRunning() },
    ];
  }

  async teardown(revision: number, signal: AbortSignal) {
    this.logger.log(
      `Turning container workspaces off for feature revision ${revision}.`,
    );
    const rows = await this.rows.list();
    await this.stopEach(
      rows.filter((row) => holdsRuntime(row) || this.status.operation(row.id)),
      signal,
      (id) => this.workspaces.shutDown(id),
    );
  }

  private async stopUnprotected(signal: AbortSignal) {
    await this.stopEach(await this.behindFirewall(), signal, (id) =>
      this.workspaces.stopUnprotected(id),
    );
  }

  /** The running ones that may not run without the firewall. */
  private async behindFirewall() {
    const rows = await this.rows.listRunning();
    return rows.filter((row) => this.runtime.runsBehindFirewall(row));
  }

  private register(handler: FeatureShutdownHandler) {
    this.unregister.push(this.features.registerShutdownHandler(handler));
  }

  /** Tries every workspace before it reports that one could not be stopped. */
  private async stopEach(
    rows: readonly ContainerWorkspace[],
    signal: AbortSignal,
    stop: (id: string) => Promise<boolean>,
  ) {
    let problem: object | undefined;
    for (const { id } of rows) {
      signal.throwIfAborted();
      if (await stop(id)) continue;
      problem ??=
        this.status.problem(id) ??
        errorBody('unavailable', 'A container workspace could not be stopped.');
    }
    if (problem) throw new ServiceUnavailableException(problem);
  }
}
