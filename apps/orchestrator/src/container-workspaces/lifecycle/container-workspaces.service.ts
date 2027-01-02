import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { workspaceResourceNames } from '@rebroid/core/container-workspaces/naming';
import {
  isWithinRanges,
  workspaceNetworkOf,
} from '@rebroid/core/container-workspaces/network';
import type {
  ContainerWorkspace as ContainerWorkspaceView,
  CreateContainerWorkspace,
  DeleteContainerWorkspace,
  SetWorkspaceColor,
  SetWorkspaceIdleLimit,
  StartContainerWorkspace,
  WorkspaceProblem,
} from '@rebroid/core/contracts/container-workspaces';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { getErrorMessage } from '../../common/error-message';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import type { WorkspaceHost } from '../hosts/workspace-host';
import { WorkspaceHosts } from '../hosts/workspace-hosts.service';
import { WorkspacePlacement } from '../hosts/workspace-placement.service';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import {
  ContainerWorkspacesRepository,
  WorkspaceClaimLostError,
} from '../persistence/container-workspaces.repository';
import { findFreeSubnet } from '../runtime/workspace-subnets';
import { type Caller, canSeeWorkspace } from '../scope/caller';
import {
  type WorkspaceStartPlan,
  WorkspaceStartPlans,
} from '../templates/workspace-start-plans.service';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';
import { WorkspaceChanges } from './workspace-changes';
import {
  firewallTurnedOff,
  gatewayDown,
  workspaceBusy,
  workspaceHomeNotDeleted,
  workspaceNetworkUnavailable,
  workspaceNotFound,
} from './workspace-errors';
import { WorkspaceQuotaService } from './workspace-quota.service';
import { type WorkspaceOperation, WorkspaceStatus } from './workspace-status';
import { WorkspaceViews } from './workspace-views';

/** How often a start moves on to another subnet when the host already uses the one it has. */
const subnetRetries = 3;

/** `Firefox`, then `Firefox 2` and on. */
const firstFreeName = (name: string, used: ReadonlySet<string>) => {
  let free = name;
  for (let next = 2; used.has(free); next += 1) free = `${name} ${next}`;
  return free;
};

/**
 * Creates, starts, stops and deletes container workspaces. Each start copies
 * what it needs from the template, inside the transaction that admits it. A
 * home that is not kept goes with the container, at every stop, and so does the
 * one that a clean run has in place of a kept home. A request is
 * checked and admitted, and answered with the workspace as it is then; the
 * work on the engine goes on after that and is told through WorkspaceChanges.
 */
@Injectable()
export class ContainerWorkspacesService {
  private readonly logger = new Logger(ContainerWorkspacesService.name);
  private readonly prefix: string;
  private readonly subnetRanges: string[];
  /** Subnets that each host refused, because something else there uses them. */
  private readonly refusedSubnets = new Map<string, Set<string>>();

  constructor(
    config: ConfigService,
    private readonly workspaces: ContainerWorkspacesRepository,
    private readonly plans: WorkspaceStartPlans,
    private readonly quota: WorkspaceQuotaService,
    private readonly hosts: WorkspaceHosts,
    private readonly placement: WorkspacePlacement,
    private readonly status: WorkspaceStatus,
    private readonly views: WorkspaceViews,
    private readonly changes: WorkspaceChanges,
    private readonly features: FeatureFlagsService,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
  ) {
    this.prefix = config.getOrThrow<string>('app.docker.resourcePrefix');
    this.subnetRanges = config.getOrThrow<string[]>(
      'app.streamRelay.workspaceSubnets',
    );
  }

  async get(caller: Caller, id: string): Promise<ContainerWorkspaceView> {
    const { hostId } = await this.visible(caller, id);
    await this.views.observe([hostId]);
    return this.views.view(await this.visible(caller, id));
  }

  /** The workspace, or `not_found` when it does not exist or the caller may not know of it. */
  async visible(caller: Caller, id: string): Promise<ContainerWorkspace> {
    const row = await this.workspaces.find(id);
    if (!row || !canSeeWorkspace(caller, row.ownerUserId))
      throw workspaceNotFound();
    return row;
  }

  async create(
    caller: Caller,
    maxOpenMachines: number | undefined,
    { templateId, keepHome = true }: CreateContainerWorkspace,
  ): Promise<ContainerWorkspaceView> {
    this.admission.assertOpen('device_change');
    const answers = await this.placement.ask(caller, templateId);
    const id = randomUUID();
    const names = workspaceResourceNames(this.prefix, id);
    const ownerUserId = caller.userId;
    const { row, plan } = await this.admit(async (manager) => {
      const plan = await this.plans.read(manager, caller, templateId);
      const { template, snapshot } = plan;
      await this.quota.assertCount(manager, ownerUserId, template);
      await this.quota.assertRoom(
        manager,
        { ...snapshot, ownerUserId },
        maxOpenMachines,
      );
      const hostId = await this.placement.choose(
        manager,
        { caller, template, homeHostId: null, workspace: snapshot },
        answers,
      );
      const keepsHome = keepHome && template.home !== 'temporary';
      const row = await this.workspaces.insert(manager, {
        id,
        hostId,
        ...snapshot,
        name: firstFreeName(
          template.name,
          await this.workspaces.ownedNames(manager, ownerUserId),
        ),
        color: template.color,
        ownerUserId,
        templateId,
        desiredState: 'running',
        containerId: null,
        networkName: names.network,
        ...(await this.freeSubnet(manager, hostId)),
        homeVolume: keepsHome ? names.keptHome : names.temporaryHome,
        keepHome: keepsHome,
        cleanRun: false,
        ownIdleMinutes: null,
        lastViewedAt: null,
        reservation: this.workspaces.newReservation(),
      });
      return { row, plan };
    });
    this.launch(row, plan);
    return this.views.view(row);
  }

  async start(
    caller: Caller,
    maxOpenMachines: number | undefined,
    id: string,
    { clean }: StartContainerWorkspace = { clean: false },
  ): Promise<ContainerWorkspaceView> {
    this.admission.assertOpen('device_start');
    let row = await this.visible(caller, id);
    const current = this.status.operation(id);
    if (current?.kind === 'starting') return this.views.view(row);
    if (current && current.kind !== 'settling') throw workspaceBusy();
    if (current || row.reservation || row.desiredState === 'running') {
      // It may have stopped by itself or been interrupted since.
      await this.settle(id);
      row = await this.visible(caller, id);
      if (row.desiredState === 'running' && !row.reservation)
        return this.views.view(row);
    }
    const homeHostId = row.keepHome ? row.hostId : null;
    const answers = await this.placement.ask(
      caller,
      row.templateId,
      homeHostId,
    );
    const { claimed, plan } = await this.admit(async (manager) => {
      const fresh = await this.workspaces.find(id, manager);
      if (!fresh) throw workspaceNotFound();
      if (fresh.reservation || fresh.desiredState === 'running')
        throw workspaceBusy();
      const plan = await this.plans.read(manager, caller, fresh.templateId);
      await this.quota.assertRoom(
        manager,
        { ...plan.snapshot, ownerUserId: fresh.ownerUserId },
        maxOpenMachines,
      );
      const hostId = await this.placement.choose(
        manager,
        {
          caller,
          template: plan.template,
          homeHostId,
          workspace: plan.snapshot,
        },
        answers,
      );
      const claimed = await this.workspaces.claim(
        fresh,
        {
          ...plan.snapshot,
          // Its addresses may be taken there.
          ...(hostId !== fresh.hostId && {
            hostId,
            ...(await this.freeSubnet(manager, hostId)),
          }),
          cleanRun: clean && fresh.keepHome,
          desiredState: 'running',
        },
        manager,
      );
      return { claimed, plan };
    });
    this.launch(claimed, plan);
    return this.views.view(claimed);
  }

  /** Also ends a start that is still going on. */
  async stop(caller: Caller, id: string): Promise<ContainerWorkspaceView> {
    const row = await this.visible(caller, id);
    const current = this.status.operation(id);
    if (current?.kind === 'removing') throw workspaceBusy();
    const stopped =
      !current && !row.reservation && row.desiredState === 'stopped';
    if (current?.kind !== 'stopping' && !stopped) this.beginStop(id);
    return this.views.view(row);
  }

  async remove(
    caller: Caller,
    id: string,
    { deleteHome }: DeleteContainerWorkspace,
  ): Promise<ContainerWorkspaceView> {
    this.admission.assertOpen('device_change');
    const row = await this.visible(caller, id);
    if (this.status.operation(id)?.kind === 'removing') throw workspaceBusy();
    this.begin(id, 'removing', () =>
      this.whileClaimed(id, async (claimed) => {
        await this.clear(claimed);
        if (deleteHome) await this.removeHome(claimed);
        await this.workspaces.delete(claimed);
        this.status.forget(id);
      }),
    );
    return this.views.view(row);
  }

  /** Deletes the kept home of a stopped workspace. The next start makes an empty one. */
  async resetHome(caller: Caller, id: string): Promise<ContainerWorkspaceView> {
    this.admission.assertOpen('device_change');
    const row = await this.visible(caller, id);
    const isStopped = ({ desiredState, reservation }: ContainerWorkspace) =>
      desiredState === 'stopped' && !reservation;
    if (this.status.operation(id) || !isStopped(row)) throw workspaceBusy();
    const reset = this.begin(id, 'settling', () =>
      this.whileClaimed(id, async (claimed) => {
        if (claimed.desiredState !== 'stopped') throw workspaceBusy();
        // The container of the last run still holds the volume.
        await this.clear(claimed);
        await this.removeHome(claimed);
        await this.settledAsStopped(claimed, { containerId: null });
      }),
    );
    if (!(await reset.done)) throw workspaceHomeNotDeleted();
    return this.views.view(await this.visible(caller, id));
  }

  /** Whether the caller may is for web to decide, which knows its permissions. */
  async setIdleLimit(
    caller: Caller,
    id: string,
    { minutes }: SetWorkspaceIdleLimit,
  ): Promise<ContainerWorkspaceView> {
    await this.visible(caller, id);
    await this.workspaces.setOwnIdleMinutes(id, minutes);
    // The next check announces the stop again if it is still near.
    this.status.setStopsAt(id, null);
    await this.changes.publish(id);
    return this.views.view(await this.visible(caller, id));
  }

  /** Sets the colour of its icon, also in the middle of a change. */
  async setColor(
    caller: Caller,
    id: string,
    { color }: SetWorkspaceColor,
  ): Promise<ContainerWorkspaceView> {
    await this.visible(caller, id);
    await this.workspaces.setColor(id, color);
    await this.changes.publish(id);
    return this.views.view(await this.visible(caller, id));
  }

  /** Call it while somebody watches the workspace. */
  async markViewed(id: string) {
    await this.workspaces.markViewed(id, new Date());
    if (this.status.setStopsAt(id, null)) await this.changes.publish(id);
  }

  /** Stops the workspace unless somebody watched it since `lastViewedAt`. */
  stopIdle({ id, lastViewedAt }: ContainerWorkspace) {
    return this.beginStop(id, {
      isWanted: (row) =>
        row.lastViewedAt?.getTime() === lastViewedAt?.getTime(),
    }).done;
  }

  /** Stops a workspace after the firewall was turned off, and says why. False when that failed. */
  stopUnprotected(id: string) {
    const current = this.status.operation(id);
    if (current?.kind === 'stopping' || current?.kind === 'removing')
      return current.done;
    return this.beginStop(id, {
      // A start that this ends leaves it stopped.
      isWanted: (row) =>
        current?.kind === 'starting' || row.desiredState === 'running',
      problem: firewallTurnedOff,
    }).done;
  }

  /** Ends whatever the workspace is doing and removes all but a home that is kept. False when that failed. */
  shutDown(id: string) {
    return this.begin(id, 'stopping', async () => {
      const row = await this.workspaces.find(id);
      if (!row) return;
      // The row stays reserved when this fails, so that `settle` tries again.
      const claimed = await this.workspaces.claim(row);
      await this.clear(claimed);
      await this.settledAsStopped(claimed, { containerId: null });
    }).done;
  }

  /**
   * Leaves the workspaces of deleted accounts without an owner and shuts down
   * those that run, which goes on after the answer. Every workspace stays, with
   * a home that is kept, for administrators. Returns how many there are.
   */
  async clearOwners(ownerUserIds: readonly string[]): Promise<number> {
    const rows = await this.workspaces.clearOwners(ownerUserIds);
    for (const { id, desiredState, reservation } of rows)
      if (desiredState === 'running' || reservation) void this.shutDown(id);
      else void this.changes.publish(id);
    return rows.length;
  }

  /**
   * Makes the row agree with the engine again: after a container stopped by
   * itself or was started by something else, and after an interrupted change,
   * whose container may lack its firewall policy. A silent engine changes nothing.
   */
  async settle(id: string) {
    const current = this.status.operation(id);
    if (current) {
      if (current.kind === 'settling') await current.done;
      return;
    }
    await this.begin(id, 'settling', () =>
      this.whileClaimed(id, async (claimed, interrupted) => {
        if (interrupted) {
          await this.halt(claimed, interrupted);
          return;
        }
        const container = await this.hosts.of(claimed.hostId).inspect(id);
        const running = container?.running ?? false;
        // Something else may have started a container that Rebroid did not protect.
        const isOwn = container?.containerId === claimed.containerId;
        if (running && isOwn && claimed.desiredState === 'running') {
          this.status.setRunning(claimed, claimed.containerId);
          await this.workspaces.update(claimed, { reservation: null });
          return;
        }
        if (running || !this.keepsRun(claimed)) await this.halt(claimed);
        else await this.settledAsStopped(claimed);
        if (claimed.desiredState === 'running')
          this.status.setProblem(id, {
            code: 'workspace_not_running',
            message: 'The container stopped by itself.',
          });
      }),
    ).done;
  }

  /** Removes a container whose workspace is gone from the host, and leaves a home that was kept. */
  async clearOrphan(hostId: string, id: string) {
    const host = this.hosts.of(hostId);
    await host.clear(id);
    await host.removeHome({ id, homeVolume: this.temporaryHomeOf(id) });
  }

  private temporaryHomeOf(id: string) {
    return workspaceResourceNames(this.prefix, id).temporaryHome;
  }

  /**
   * Runs the transaction that admits a start. The features that the start
   * needs cannot be turned off before the row says that it runs, and then
   * they find it.
   */
  private admit<T>(run: (manager: EntityManager) => Promise<T>) {
    return this.features.runWithStableFlags(() =>
      this.workspaces.transaction(run),
    );
  }

  /** Removes all that the workspace has on the engine but a home that is kept. */
  private async clear(row: ContainerWorkspace) {
    await this.hosts.of(row.hostId).clear(row.id);
    // Only now is nothing left that uses it.
    if (!this.keepsRun(row)) await this.removeHome(this.withRunHome(row));
  }

  private removeHome(row: ContainerWorkspace) {
    return this.hosts.of(row.hostId).removeHome(row);
  }

  /** Whether the files of this run outlive it. */
  private keepsRun({ keepHome, cleanRun }: ContainerWorkspace) {
    return keepHome && !cleanRun;
  }

  /** The workspace with the home that this run uses. */
  private withRunHome(row: ContainerWorkspace): ContainerWorkspace {
    return row.cleanRun
      ? { ...row, homeVolume: this.temporaryHomeOf(row.id) }
      : row;
  }

  /** Stops the workspace. What an interrupted change left is removed, as its container may lack its policy. */
  private async halt(row: ContainerWorkspace, interrupted = false) {
    if (this.keepsRun(row) && !interrupted) {
      await this.hosts.of(row.hostId).stop(row.id);
      await this.settledAsStopped(row);
      return;
    }
    await this.clear(row);
    await this.settledAsStopped(row, { containerId: null });
  }

  private beginStop(
    id: string,
    {
      isWanted = () => true,
      problem,
    }: {
      /** Asked about the row as it is when the stop begins. An interrupted one is always stopped. */
      isWanted?: (row: ContainerWorkspace) => boolean;
      /** Why Rebroid stops it, for the console. */
      problem?: WorkspaceProblem;
    } = {},
  ) {
    return this.begin(id, 'stopping', () =>
      this.whileClaimed(id, async (claimed, interrupted) => {
        if (!interrupted && !isWanted(claimed)) {
          await this.workspaces.update(claimed, { reservation: null });
          return;
        }
        await this.halt(claimed, interrupted);
        if (problem) this.status.setProblem(id, problem);
      }),
    );
  }

  private launch(
    admitted: ContainerWorkspace,
    { image, startup }: Pick<WorkspaceStartPlan, 'image' | 'startup'>,
  ) {
    const { id } = admitted;
    const host = this.hosts.of(admitted.hostId);
    this.begin(id, 'starting', async (signal) => {
      let row = admitted;
      try {
        await host.ensureImage(image, signal, (pull) => {
          this.status.setPull(id, pull);
          void this.changes.publish(id);
        });
        this.status.setPull(id, null);
        signal.throwIfAborted();
        if (row.imageReference !== null)
          row = await this.workspaces.update(
            row,
            await host.examineOwnImage(image),
          );
        // Every start gets a new container, so it also gets a new token and a clean system.
        await this.clear(row);
        row = await this.createNetwork(host, row);
        const containerId = await host.create(
          this.withRunHome(row),
          image,
          startup,
        );
        row = await this.workspaces.update(row, { containerId });
        signal.throwIfAborted();
        this.features.assertEnabled(CONTAINER_WORKSPACES_FEATURE);
        const warning = await host.start(row);
        signal.throwIfAborted();
        await this.workspaces.update(row, {
          lastViewedAt: new Date(),
          reservation: null,
        });
        this.status.setRunning(row, containerId);
        if (warning) {
          // It names the gateway, which only administrators may know.
          this.logger.warn(`Container workspace ${id}: ${warning}`);
          this.status.setProblem(id, gatewayDown);
        }
      } catch (error) {
        if (!(error instanceof WorkspaceClaimLostError))
          await this.undoLaunch(row);
        throw error;
      }
    });
  }

  /** Leaves the row reserved when the engine does not let it finish, so that `settle` tries again. */
  private async undoLaunch(row: ContainerWorkspace) {
    try {
      await this.clear(row);
      await this.settledAsStopped(row, { containerId: null });
    } catch (error) {
      this.logger.warn(
        `Could not clean up after a failed start of container workspace ${row.id}: ${getErrorMessage(error)}`,
      );
    }
  }

  private async createNetwork(
    host: WorkspaceHost,
    row: ContainerWorkspace,
  ): Promise<ContainerWorkspace> {
    let current = isWithinRanges(this.subnetRanges, row.subnet)
      ? row
      : await this.moveToFreeSubnet(row);
    for (let retry = 0; ; retry += 1) {
      if (await host.createNetwork(current)) return current;
      this.refusedOn(row.hostId).add(current.subnet);
      if (retry === subnetRetries) throw workspaceNetworkUnavailable();
      current = await this.moveToFreeSubnet(current);
    }
  }

  private moveToFreeSubnet(row: ContainerWorkspace) {
    return this.workspaces.transaction(async (manager) =>
      this.workspaces.update(
        row,
        await this.freeSubnet(manager, row.hostId),
        manager,
      ),
    );
  }

  private refusedOn(hostId: string) {
    const refused = this.refusedSubnets.get(hostId) ?? new Set();
    this.refusedSubnets.set(hostId, refused);
    return refused;
  }

  private async freeSubnet(manager: EntityManager, hostId: string) {
    const used = await this.workspaces.usedSubnets(manager, hostId);
    const refused = this.refusedOn(hostId);
    const free = findFreeSubnet(
      this.subnetRanges,
      (subnet) => used.has(subnet) || refused.has(subnet),
    );
    if (!free) throw workspaceNetworkUnavailable();
    const { subnet, address } = workspaceNetworkOf(free);
    return { subnet, address };
  }

  private async settledAsStopped(
    row: ContainerWorkspace,
    patch: { containerId?: null } = {},
  ) {
    await this.workspaces.update(row, {
      ...patch,
      cleanRun: false,
      desiredState: 'stopped',
      reservation: null,
    });
    this.status.setRunning(row, null);
  }

  /**
   * Runs one change of the row as it is now. `interrupted` says that an
   * earlier change never ended. A change that fails gives the row back as it
   * was, because the container may still be there.
   */
  private async whileClaimed(
    id: string,
    change: (row: ContainerWorkspace, interrupted: boolean) => Promise<void>,
  ) {
    const row = await this.workspaces.find(id);
    if (!row) return;
    const claimed = await this.workspaces.claim(row);
    try {
      await change(claimed, row.reservation !== null);
    } catch (error) {
      if (!(error instanceof WorkspaceClaimLostError))
        await this.workspaces.update(claimed, { reservation: row.reservation });
      throw error;
    }
  }

  /** Begins a change that a restore waits for, and tells of its beginning and end. */
  private begin(
    id: string,
    kind: WorkspaceOperation['kind'],
    work: (signal: AbortSignal) => Promise<void>,
  ) {
    const operation = this.status.begin(id, kind, work);
    this.admission.track(
      'device_change',
      'a container workspace change',
      operation.done,
    );
    if (kind !== 'settling') void this.changes.publish(id);
    void operation.done.then(() => this.changes.publish(id));
    return operation;
  }
}
