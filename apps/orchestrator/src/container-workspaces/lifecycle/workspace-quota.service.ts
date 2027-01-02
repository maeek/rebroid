import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { freemem } from 'node:os';
import type { EntityManager } from 'typeorm';
import { workspaceKind } from '@rebroid/core/container-workspaces/naming';
import { errorBody } from '../../common/errors/error-body';
import {
  DOCKER_RESOURCE_RUNTIME,
  type DockerResourceRuntimePort,
} from '../../docker/contracts/docker-resource-runtime.port';
import {
  OPEN_MACHINE_LEDGER,
  type OpenMachineLedgerPort,
} from '../../open-machine-ledger/contracts/open-machine-ledger.port';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import type { WorkspaceTemplate } from '../persistence/workspace-template.entity';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

const mebibyte = 1024 ** 2;

export interface WorkspaceLimits {
  maxOpen: number;
  maxCpus: number;
  maxMemoryMb: number;
}

type WorkspaceSize = Pick<ContainerWorkspace, 'cpus' | 'memoryMb'>;

/** What the engine's host can give. Null is not known. */
export interface HostMemory {
  totalMb: number | null;
  freeMb: number | null;
}

const openMachineLimitReached = (open: number, limit: number) =>
  new ConflictException(
    errorBody(
      'open_machine_quota_exceeded',
      `Open machine limit reached (${open}/${limit}). Stop a machine or device before starting another.`,
    ),
  );

const countReached = (message: string) =>
  new ConflictException(errorBody('workspace_count_reached', message));

const limitReached = (what: string) =>
  new ConflictException(errorBody('workspace_limit_reached', what));

/** Decides whether a workspace may be made and may start, inside the transaction that admits it. It refuses and never queues. */
@Injectable()
export class WorkspaceQuotaService {
  /** For what runs. */
  readonly limits: WorkspaceLimits;
  private readonly maxPerUser: number;

  constructor(
    config: ConfigService,
    @Inject(OPEN_MACHINE_LEDGER) private readonly ledger: OpenMachineLedgerPort,
    @Inject(DOCKER_RESOURCE_RUNTIME)
    private readonly engine: Pick<DockerResourceRuntimePort, 'hostCapacity'>,
    private readonly workspaces: ContainerWorkspacesRepository,
  ) {
    const { maxOpen, maxCpus, maxMemoryMb } =
      config.getOrThrow<WorkspaceLimits>('app.containerWorkspaces');
    this.limits = { maxOpen, maxCpus, maxMemoryMb };
    this.maxPerUser = config.getOrThrow<number>(
      'app.containerWorkspaces.maxPerUser',
    );
    ledger.register(workspaceKind, async (manager, ownerUserId) =>
      ownerUserId === null
        ? 0
        : (await workspaces.runningTotals(manager, ownerUserId)).open,
    );
  }

  /** Fails when the container engine does not answer. Ask before the transaction, which must not wait for it. */
  async hostMemory(): Promise<HostMemory> {
    const { memoryBytes } = await this.engine.hostCapacity();
    return {
      totalMb: memoryBytes && Math.floor(memoryBytes / mebibyte),
      // Only Linux tells what programs can still get. Elsewhere the engine runs in a machine of its own.
      freeMb:
        process.platform === 'linux' ? Math.floor(freemem() / mebibyte) : null,
    };
  }

  /** Refuses one more than the owner may have in all or from the template, running or not: each keeps a subnet. */
  async assertCount(
    manager: EntityManager,
    ownerUserId: string,
    {
      id,
      containersPerUser,
    }: Pick<WorkspaceTemplate, 'containersPerUser' | 'id'>,
  ) {
    const owned = await this.workspaces.countOwned(manager, ownerUserId);
    if (owned >= this.maxPerUser)
      throw countReached(
        'You have reached the limit of containers for your account.',
      );
    const ofTemplate = await this.workspaces.countFromTemplate(
      manager,
      ownerUserId,
      id,
    );
    if (ofTemplate >= containersPerUser)
      throw countReached(
        `You have reached the limit of containers from this template (${containersPerUser}).`,
      );
  }

  /** `maxOpenMachines` is the owner's limit over every kind of machine. */
  async assertRoom(
    manager: EntityManager,
    workspace: WorkspaceSize & Pick<ContainerWorkspace, 'ownerUserId'>,
    maxOpenMachines: number | undefined,
    host: HostMemory,
  ) {
    const { ownerUserId } = workspace;
    await this.ledger.assertOpenMachineSlot(
      manager,
      ownerUserId,
      maxOpenMachines,
      openMachineLimitReached,
      CONTAINER_WORKSPACES_FEATURE,
    );
    if (ownerUserId !== null) {
      const used = await this.workspaces.runningTotals(manager, ownerUserId);
      if (used.open >= this.limits.maxOpen)
        throw openMachineLimitReached(used.open, this.limits.maxOpen);
      this.assertTotals(used, workspace);
    }
    await this.assertHostMemory(manager, workspace, host);
  }

  private assertTotals(used: WorkspaceSize, wanted: WorkspaceSize) {
    const { maxCpus, maxMemoryMb } = this.limits;
    if (used.cpus + wanted.cpus > maxCpus)
      throw limitReached(
        `The container needs ${wanted.cpus} CPUs, and ${Math.max(0, maxCpus - used.cpus)} of ${maxCpus} are left.`,
      );
    if (used.memoryMb + wanted.memoryMb > maxMemoryMb)
      throw limitReached(
        `The container needs ${wanted.memoryMb} MB of memory, and ${Math.max(0, maxMemoryMb - used.memoryMb)} of ${maxMemoryMb} MB are left.`,
      );
  }

  /** Those that run may still take all the memory they were promised. */
  private async assertHostMemory(
    manager: EntityManager,
    { memoryMb }: WorkspaceSize,
    { totalMb, freeMb }: HostMemory,
  ) {
    const { memoryMb: promisedMb } =
      await this.workspaces.runningTotals(manager);
    const availableMb = Math.max(
      0,
      Math.min(
        totalMb === null ? Infinity : totalMb - promisedMb,
        freeMb ?? Infinity,
      ),
    );
    if (memoryMb <= availableMb) return;
    throw new ConflictException(
      errorBody(
        'workspace_host_memory',
        `The container needs ${memoryMb} MB of memory, and the server has ${availableMb} MB left.`,
        { retryable: true },
      ),
    );
  }
}
