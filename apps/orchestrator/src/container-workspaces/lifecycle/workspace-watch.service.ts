import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { localHostId } from '@rebroid/core/contracts/host-values';
import { getErrorMessage } from '../../common/error-message';
import { type ManagedContainerListing } from '../../docker/contracts/managed-containers.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { WorkspaceHosts } from '../hosts/workspace-hosts.service';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { ContainerWorkspacesService } from './container-workspaces.service';
import { WorkspaceChanges } from './workspace-changes';
import { WorkspaceStatus } from './workspace-status';
import { WorkspaceViews } from './workspace-views';

const checkEveryMs = 30_000;
const minuteMs = 60_000;
/** How long before an idle stop the open pages hear of it, or half of a shorter idle time. */
const warnBeforeMs = 5 * minuteMs;

/**
 * While the feature is on, compares the rows with the containers of this
 * installation, the first time right after Rebroid starts, and stops
 * workspaces that nobody watches or that lost their firewall.
 */
@Injectable()
export class WorkspaceWatchService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(WorkspaceWatchService.name);
  private unsubscribe: (() => void)[] = [];
  private timer?: NodeJS.Timeout;
  private checking?: Promise<void>;
  /** An agent came or left during a check, which may have asked it before. */
  private outdated = false;

  constructor(
    private readonly features: FeatureFlagsService,
    private readonly rows: ContainerWorkspacesRepository,
    private readonly workspaces: ContainerWorkspacesService,
    private readonly runtime: WorkspaceRuntimeService,
    private readonly hosts: WorkspaceHosts,
    private readonly status: WorkspaceStatus,
    private readonly views: WorkspaceViews,
    private readonly changes: WorkspaceChanges,
  ) {}

  onApplicationBootstrap() {
    this.unsubscribe = [
      this.features.subscribe(() => this.follow()),
      this.hosts.subscribe(() => this.agentChanged()),
    ];
    this.follow();
  }

  onModuleDestroy() {
    for (const unsubscribe of this.unsubscribe) unsubscribe();
    this.stopTimer();
  }

  /** One check at a time. It never rejects. */
  check(): Promise<void> {
    this.checking ??= this.run()
      .catch((error: unknown) => {
        this.logger.warn(
          `Could not check the container workspaces: ${getErrorMessage(error)}`,
        );
      })
      .finally(() => {
        this.checking = undefined;
        if (!this.outdated) return;
        this.outdated = false;
        if (this.timer) void this.check();
      });
    return this.checking;
  }

  private agentChanged() {
    if (!this.timer) return;
    if (this.checking) this.outdated = true;
    else void this.check();
  }

  private follow() {
    if (!this.features.isEnabled(CONTAINER_WORKSPACES_FEATURE)) {
      this.stopTimer();
      return;
    }
    if (this.timer) return;
    this.timer = setInterval(() => void this.check(), checkEveryMs);
    this.timer.unref();
    void this.check();
  }

  private stopTimer() {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private async run() {
    const hostIds = new Set([
      localHostId,
      ...this.hosts.ready(),
      ...(await this.rows.usedHostIds()),
    ]);
    // The containers come first: a container is made after its row, so one without a row is an orphan.
    const listings = await this.views.observe([...hostIds]);
    const rows = await this.rows.list();
    await this.changes.publishNewStates(rows);
    // A slow host must not keep the others waiting.
    await Promise.all(
      [...listings].map(async ([hostId, containers]) => {
        if (!containers) return;
        const here = rows.filter((row) => row.hostId === hostId);
        await this.removeOrphans(hostId, containers, here);
        for (const row of here)
          if (!this.status.operation(row.id) && !this.agrees(row, containers))
            await this.workspaces.settle(row.id);
      }),
    );
    for (const row of await this.rows.list()) {
      if (!listings.get(row.hostId)) continue;
      if (row.hostId === localHostId && this.runtime.firewallTurnedOff(row))
        await this.stopUnprotected(row);
      else await this.checkIdle(row);
    }
  }

  private agrees(
    { id, containerId, desiredState, reservation }: ContainerWorkspace,
    containers: readonly ManagedContainerListing[],
  ) {
    if (reservation) return false;
    const running = containers.find(
      (container) => container.ownerId === id && container.running,
    );
    return desiredState === 'running'
      ? running?.containerId === containerId
      : !running;
  }

  /** The engine lists only containers with the labels of this installation. */
  private async removeOrphans(
    hostId: string,
    containers: readonly ManagedContainerListing[],
    rows: readonly ContainerWorkspace[],
  ) {
    const known = new Set(rows.map(({ id }) => id));
    for (const { ownerId } of containers) {
      if (known.has(ownerId)) continue;
      this.logger.warn(
        `Removing the container of a workspace that no longer exists (${ownerId}).`,
      );
      // One that cannot be removed now must not keep the check from the others.
      await this.workspaces
        .clearOrphan(hostId, ownerId)
        .catch((error: unknown) =>
          this.logger.warn(
            `Could not remove the container of ${ownerId}: ${getErrorMessage(error)}`,
          ),
        );
    }
  }

  /** Turning the firewall off stops them at once. This is for what that left, or what ran on before a restart. */
  private async stopUnprotected({ id, desiredState }: ContainerWorkspace) {
    if (desiredState === 'running' && !this.status.operation(id))
      await this.workspaces.stopUnprotected(id);
  }

  private async checkIdle(row: ContainerWorkspace) {
    const { id, lastViewedAt } = row;
    const idleMs = this.views.idleMinutesOf(row) * minuteMs;
    // 0 is never.
    if (idleMs <= 0) return;
    if (!lastViewedAt || this.status.stateOf(row) !== 'running') return;
    const now = Date.now();
    const due = lastViewedAt.getTime() + idleMs;
    const warnMs = Math.min(warnBeforeMs, idleMs / 2);
    if (now < due - warnMs) return;
    const announced = this.status.stopsAt(id);
    if (!announced) {
      // Rebroid may have been away at the time to warn, and still warns first.
      this.status.setStopsAt(id, new Date(Math.max(due, now + warnMs)));
      await this.changes.publish(id);
      return;
    }
    if (now >= announced.getTime()) await this.workspaces.stopIdle(row);
  }
}
