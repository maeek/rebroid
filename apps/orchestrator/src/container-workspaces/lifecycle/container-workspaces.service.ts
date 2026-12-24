import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  ContainerWorkspace as ContainerWorkspaceView,
  CreateContainerWorkspace,
  DeleteContainerWorkspace,
  WorkspaceProblem,
} from '@rebroid/core/contracts/container-workspaces';
import { randomUUID } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import { getErrorMessage } from '../../common/error-message';
import { errorBody } from '../../common/errors/error-body';
import {
  MANAGED_CONTAINERS,
  SubnetInUseError,
  type ManagedContainersPort,
} from '../../docker/contracts/managed-containers.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import {
  HOST_DISK,
  type HostDiskPort,
} from '../../host-disk/contracts/host-disk.port';
import {
  INSTANCE_ADMISSION,
  type InstanceAdmissionPort,
} from '../../instance-admission/contracts/instance-admission.port';
import { findWorkspaceImage } from '../catalog/workspace-images';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import {
  ContainerWorkspacesRepository,
  WorkspaceClaimLostError,
} from '../persistence/container-workspaces.repository';
import {
  findFreeSubnet,
  isWithinRanges,
  workspaceNetworkOf,
} from '../runtime/workspace-subnets';
import { WorkspaceRuntimeService } from '../runtime/workspace-runtime.service';
import { type Caller, canSeeWorkspace } from '../scope/caller';
import {
  CONTAINER_WORKSPACES_FEATURE,
  workspaceOwner,
} from '../workspace-kind';
import { WorkspaceChanges } from './workspace-changes';
import {
  firewallTurnedOff,
  workspaceBusy,
  workspaceNeedsFirewall,
  workspaceNetworkUnavailable,
  workspaceNotFound,
} from './workspace-errors';
import { WorkspaceQuotaService } from './workspace-quota.service';
import { type WorkspaceOperation, WorkspaceStatus } from './workspace-status';
import { WorkspaceViews } from './workspace-views';

/** How often a start moves on to another subnet when the host already uses the one it has. */
const subnetRetries = 3;

/**
 * Creates, starts, stops and deletes container workspaces. A request is
 * checked and admitted, and answered with the workspace as it is then; the
 * work on the engine goes on after that and is told through WorkspaceChanges.
 */
@Injectable()
export class ContainerWorkspacesService {
  private readonly logger = new Logger(ContainerWorkspacesService.name);
  private readonly prefix: string;
  private readonly subnetRanges: string[];
  /** Subnets the engine refused, because something else on the host uses them. */
  private readonly refusedSubnets = new Set<string>();

  constructor(
    config: ConfigService,
    private readonly workspaces: ContainerWorkspacesRepository,
    private readonly quota: WorkspaceQuotaService,
    private readonly runtime: WorkspaceRuntimeService,
    private readonly status: WorkspaceStatus,
    private readonly views: WorkspaceViews,
    private readonly changes: WorkspaceChanges,
    private readonly features: FeatureFlagsService,
    @Inject(MANAGED_CONTAINERS)
    private readonly containers: ManagedContainersPort,
    @Inject(INSTANCE_ADMISSION)
    private readonly admission: InstanceAdmissionPort,
    @Inject(HOST_DISK) private readonly disk: HostDiskPort,
  ) {
    this.prefix = config.getOrThrow<string>('app.docker.resourcePrefix');
    this.subnetRanges = config.getOrThrow<string[]>(
      'app.streamRelay.workspaceSubnets',
    );
  }

  async get(caller: Caller, id: string): Promise<ContainerWorkspaceView> {
    await this.views.observeEngine();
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
    { name, imageId, memoryMb, cpus, start = true }: CreateContainerWorkspace,
  ): Promise<ContainerWorkspaceView> {
    this.admission.assertOpen('device_change');
    const image = findWorkspaceImage(imageId);
    if (!image)
      throw new BadRequestException(
        errorBody('validation', 'Rebroid does not offer this image.', {
          fields: ['imageId'],
        }),
      );
    const size = {
      memoryMb: memoryMb ?? image.defaults.memoryMb,
      cpus: cpus ?? image.defaults.cpus,
    };
    this.quota.assertSize(size);
    await this.disk.assertRoom();
    const admit = start ? await this.startAdmission(maxOpenMachines) : null;
    const id = randomUUID();
    const row = await this.workspaces.transaction(async (manager) => {
      const workspace = { ...size, ownerUserId: caller.userId };
      await this.quota.assertCount(manager, caller.userId);
      await admit?.(manager, workspace);
      return this.workspaces.insert(manager, {
        id,
        ...workspace,
        name: name.trim(),
        imageId,
        imageDigest: image.digest,
        selkiesVersion: image.selkiesVersion,
        desiredState: start ? 'running' : 'stopped',
        containerId: null,
        networkName: `${this.prefix}-workspace-${id}`,
        ...(await this.freeSubnet(manager)),
        homeVolume: `${this.prefix}-workspace-home-${id}`,
        lastViewedAt: null,
        reservation: start ? this.workspaces.newReservation() : null,
      });
    });
    if (start) this.launch(row);
    else void this.changes.publish(id);
    return this.views.view(row);
  }

  async start(
    caller: Caller,
    maxOpenMachines: number | undefined,
    id: string,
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
    await this.disk.assertRoom();
    const admit = await this.startAdmission(maxOpenMachines);
    const claimed = await this.workspaces.transaction(async (manager) => {
      const fresh = await this.workspaces.find(id, manager);
      if (!fresh) throw workspaceNotFound();
      if (fresh.reservation || fresh.desiredState === 'running')
        throw workspaceBusy();
      await admit(manager, fresh);
      return this.workspaces.claim(fresh, { desiredState: 'running' }, manager);
    });
    this.launch(claimed);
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
        await this.runtime.clear(id);
        if (deleteHome)
          await this.containers.removeVolume(
            workspaceOwner(id),
            claimed.homeVolume,
          );
        await this.workspaces.delete(claimed);
        this.status.forget(id);
      }),
    );
    return this.views.view(row);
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

  /** Ends whatever the workspace is doing and removes all but its home volume. False when that failed. */
  shutDown(id: string) {
    return this.begin(id, 'stopping', async () => {
      const row = await this.workspaces.find(id);
      if (!row) return;
      // The row stays reserved when this fails, so that `settle` tries again.
      const claimed = await this.workspaces.claim(row);
      await this.runtime.clear(id);
      await this.settledAsStopped(claimed, { containerId: null });
    }).done;
  }

  /**
   * Leaves the workspaces of deleted accounts without an owner and shuts down
   * those that run, which goes on after the answer. Every workspace stays with
   * its home volume, for administrators. Returns how many there are.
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
          await this.runtime.clear(id);
          await this.settledAsStopped(claimed, { containerId: null });
          return;
        }
        const { running, foreign } = await this.runtime.observe(claimed);
        if (running && !foreign && claimed.desiredState === 'running') {
          this.status.setRunning(id, claimed.containerId);
          await this.workspaces.update(claimed, { reservation: null });
          return;
        }
        if (running) await this.runtime.stop(claimed);
        await this.settledAsStopped(claimed);
        if (claimed.desiredState === 'running')
          this.status.setProblem(id, {
            code: 'workspace_not_running',
            message: 'The container stopped by itself.',
          });
      }),
    ).done;
  }

  /** Removes a container whose workspace is gone, and leaves its volume. */
  clearOrphan(id: string) {
    return this.runtime.clear(id);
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
        if (interrupted) await this.runtime.clear(id);
        else await this.runtime.stop(claimed);
        await this.settledAsStopped(
          claimed,
          interrupted ? { containerId: null } : {},
        );
        if (problem) this.status.setProblem(id, problem);
      }),
    );
  }

  /**
   * Checks everything about a start that does not need the transaction, and
   * returns what the transaction asks.
   */
  private async startAdmission(maxOpenMachines: number | undefined) {
    if (this.runtime.firewallMissing) throw workspaceNeedsFirewall();
    const host = await this.quota.hostMemory();
    return (
      manager: EntityManager,
      workspace: Pick<ContainerWorkspace, 'cpus' | 'memoryMb' | 'ownerUserId'>,
    ) => this.quota.assertRoom(manager, workspace, maxOpenMachines, host);
  }

  private launch(admitted: ContainerWorkspace) {
    const { id } = admitted;
    this.begin(id, 'starting', async (signal) => {
      let row = admitted;
      try {
        const image = findWorkspaceImage(row.imageId);
        if (!image)
          throw new ConflictException(
            errorBody('conflict', 'Rebroid no longer offers this image.'),
          );
        row = await this.workspaces.update(row, {
          imageDigest: image.digest,
          selkiesVersion: image.selkiesVersion,
        });
        await this.runtime.ensureImage(image, signal, (pull) => {
          this.status.setPull(id, pull);
          void this.changes.publish(id);
        });
        this.status.setPull(id, null);
        signal.throwIfAborted();
        // Every start gets a new container, so it also gets a new token and a clean system.
        await this.runtime.clear(id);
        row = await this.createNetwork(row);
        const containerId = await this.runtime.create(row, image);
        row = await this.workspaces.update(row, { containerId });
        signal.throwIfAborted();
        this.features.assertEnabled(CONTAINER_WORKSPACES_FEATURE);
        await this.runtime.start(row);
        signal.throwIfAborted();
        await this.workspaces.update(row, {
          lastViewedAt: new Date(),
          reservation: null,
        });
        this.status.setRunning(id, containerId);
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
      await this.runtime.clear(row.id);
      await this.settledAsStopped(row, { containerId: null });
    } catch (error) {
      this.logger.warn(
        `Could not clean up after a failed start of container workspace ${row.id}: ${getErrorMessage(error)}`,
      );
    }
  }

  private async createNetwork(
    row: ContainerWorkspace,
  ): Promise<ContainerWorkspace> {
    let current = isWithinRanges(this.subnetRanges, row.subnet)
      ? row
      : await this.moveToFreeSubnet(row);
    for (let retry = 0; ; retry += 1) {
      const { subnet, gateway } = workspaceNetworkOf(current.subnet);
      try {
        await this.containers.createNetwork(workspaceOwner(row.id), {
          name: row.networkName,
          subnet,
          gateway,
        });
        return current;
      } catch (error) {
        if (!(error instanceof SubnetInUseError)) throw error;
        this.refusedSubnets.add(subnet);
        if (retry === subnetRetries) throw workspaceNetworkUnavailable();
        current = await this.moveToFreeSubnet(current);
      }
    }
  }

  private moveToFreeSubnet(row: ContainerWorkspace) {
    return this.workspaces.transaction(async (manager) =>
      this.workspaces.update(row, await this.freeSubnet(manager), manager),
    );
  }

  private async freeSubnet(manager: EntityManager) {
    const used = await this.workspaces.usedSubnets(manager);
    const free = findFreeSubnet(
      this.subnetRanges,
      (subnet) => used.has(subnet) || this.refusedSubnets.has(subnet),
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
      desiredState: 'stopped',
      reservation: null,
    });
    this.status.setRunning(row.id, null);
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
