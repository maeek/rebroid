import { Inject, Injectable } from '@nestjs/common';
import type {
  ContainerWorkspace as ContainerWorkspaceView,
  ContainerWorkspaces,
} from '@rebroid/core/contracts/container-workspaces';
import { readEngine } from '../../docker/contracts/engine-read';
import {
  MANAGED_CONTAINERS,
  type ManagedContainersPort,
} from '../../docker/contracts/managed-containers.port';
import { FeatureFlagsService } from '../../feature-flags/feature-flags.service';
import { findWorkspaceImage } from '../catalog/workspace-images';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import type { Caller } from '../scope/caller';
import { workspaceKind } from '../workspace-kind';
import { WorkspaceStatus } from './workspace-status';

/** The workspaces as the console shows them. */
@Injectable()
export class WorkspaceViews {
  constructor(
    private readonly workspaces: ContainerWorkspacesRepository,
    private readonly status: WorkspaceStatus,
    private readonly features: FeatureFlagsService,
    @Inject(MANAGED_CONTAINERS)
    private readonly containers: ManagedContainersPort,
  ) {}

  view(row: ContainerWorkspace): ContainerWorkspaceView {
    const image = findWorkspaceImage(row.imageId);
    return {
      id: row.id,
      name: row.name,
      ownerUserId: row.ownerUserId,
      state: this.status.stateOf(row),
      image: {
        id: row.imageId,
        name: image?.name ?? row.imageId,
        digest: row.imageDigest,
        selkiesVersion: row.selkiesVersion,
        updateAvailable:
          image !== undefined && image.digest !== row.imageDigest,
      },
      memoryMb: row.memoryMb,
      cpus: row.cpus,
      pull: this.status.operation(row.id)?.pull ?? null,
      problem: this.status.problem(row.id),
      lastViewedAt: row.lastViewedAt?.toISOString() ?? null,
      stopsAt: this.status.stopsAt(row.id)?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async list({ userId, scope }: Caller): Promise<ContainerWorkspaces> {
    const { unavailable } = await this.observeEngine();
    const rows = await this.workspaces.list(
      scope === 'all' ? undefined : userId,
    );
    return {
      workspaces: rows.map((row) => this.view(row)),
      ...(unavailable && { unavailable }),
    };
  }

  /** Asks the engine which workspaces run. A silent engine leaves them unknown, never stopped. */
  async observeEngine() {
    const since = this.status.beginObservation();
    const read = await readEngine(this.features, () =>
      this.containers.list(workspaceKind),
    );
    this.status.observed(since, read.data ?? null);
    return read;
  }
}
