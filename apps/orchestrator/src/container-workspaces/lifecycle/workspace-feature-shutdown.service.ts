import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { localHostId } from '@rebroid/core/contracts/host-values';
import { getErrorMessage } from '../../common/error-message';
import { errorBody } from '../../common/errors/error-body';
import type {
  FeatureShutdownHandler,
  FeatureShutdownImpactItem,
} from '../../feature-flags/contracts/feature-shutdown-handler';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { WorkspaceHosts } from '../hosts/workspace-hosts.service';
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
 * Those of an agent that is away are stopped when it comes back. Also stops
 * those that need the firewall of this server after it is turned off.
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
    private readonly hosts: WorkspaceHosts,
  ) {}

  onModuleInit() {
    this.unregister.push(
      this.hosts.subscribe((hostId) => void this.stopReturned(hostId)),
    );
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
    const rows = (await this.rows.list()).filter(
      (row) => holdsRuntime(row) || this.status.operation(row.id),
    );
    const reachable = rows.filter(({ hostId }) => this.isReachable(hostId));
    if (reachable.length < rows.length)
      this.logger.warn(
        `${rows.length - reachable.length} container workspaces are on agents that are away. They stop when their agent comes back.`,
      );
    await this.stopEach(reachable, signal, (id) =>
      this.workspaces.shutDown(id),
    );
  }

  /** Stops what an agent still runs from before containers were turned off. It never rejects. */
  private async stopReturned(hostId: string) {
    if (!this.isTurnedOff() || this.hosts.stateOf(hostId) !== 'ready') return;
    try {
      for (const row of await this.rows.list())
        if (row.hostId === hostId && holdsRuntime(row) && this.isTurnedOff())
          await this.workspaces.shutDown(row.id);
    } catch (error) {
      this.logger.warn(
        `Could not stop the container workspaces of host ${hostId}: ${getErrorMessage(error)}`,
      );
    }
  }

  private isReachable(hostId: string) {
    return (
      hostId === localHostId ||
      ['ready', 'removed'].includes(this.hosts.stateOf(hostId))
    );
  }

  /** By an administrator. A missing engine turns nothing off. */
  private isTurnedOff() {
    return this.features
      .getManifest()
      .features.some(
        ({ key, enabled }) => key === CONTAINER_WORKSPACES_FEATURE && !enabled,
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
    return rows.filter(
      (row) =>
        row.hostId === localHostId && this.runtime.runsBehindFirewall(row),
    );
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
