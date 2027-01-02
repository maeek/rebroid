import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  ContainerWorkspace as ContainerWorkspaceView,
  ContainerWorkspaces,
} from '@rebroid/core/contracts/container-workspaces';
import { machineColorOf } from '@rebroid/core/machines/colors';
import { workspaceKind } from '@rebroid/core/container-workspaces/naming';
import { readEngine } from '../../docker/contracts/engine-read';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../../docker/contracts/local-engine.port';
import {
  MANAGED_CONTAINERS,
  type ManagedContainersPort,
} from '../../docker/contracts/managed-containers.port';
import { bareImageId } from '../catalog/image-ids';
import {
  type OfferedImage,
  OfferedImages,
} from '../catalog/offered-images.service';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceTemplatesRepository } from '../persistence/workspace-templates.repository';
import type { Caller } from '../scope/caller';

import { WorkspaceStatus } from './workspace-status';

/** Whether a workspace last started from what is offered now. A registry may name a tag alone, whose digest only the start finds out. */
const isImageOf = (
  { imageDigest, imageReference }: ContainerWorkspace,
  { digest, start }: OfferedImage,
) =>
  imageReference === null
    ? digest === imageDigest
    : start.reference === imageReference;

/** The workspaces as the console shows them. */
@Injectable()
export class WorkspaceViews {
  /** For the workspaces whose template leaves it to the deployment. */
  private readonly idleMinutes: number;

  constructor(
    config: ConfigService,
    private readonly workspaces: ContainerWorkspacesRepository,
    private readonly templates: WorkspaceTemplatesRepository,
    private readonly images: OfferedImages,
    private readonly status: WorkspaceStatus,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    @Inject(MANAGED_CONTAINERS)
    private readonly containers: ManagedContainersPort,
  ) {
    this.idleMinutes = config.getOrThrow<number>(
      'app.containerWorkspaces.idleMinutes',
    );
  }

  /** How long the workspace runs without a viewer. 0 is never. */
  idleMinutesOf({ idleMinutes, ownIdleMinutes }: ContainerWorkspace) {
    return ownIdleMinutes ?? idleMinutes ?? this.idleMinutes;
  }

  view(row: ContainerWorkspace): ContainerWorkspaceView {
    const image = this.images.find(row.imageId);
    const templateName =
      row.templateId === null ? null : this.templates.nameOf(row.templateId);
    return {
      id: row.id,
      name: row.name,
      color: machineColorOf(row.color),
      ownerUserId: row.ownerUserId,
      state: this.status.stateOf(row),
      template:
        row.templateId === null || templateName === null
          ? null
          : { id: row.templateId, name: templateName },
      keepsHome: row.keepHome,
      cleanRun: row.cleanRun,
      idleLimit: {
        minutes: this.idleMinutesOf(row) || null,
        inheritedMinutes:
          this.idleMinutesOf({ ...row, ownIdleMinutes: null }) || null,
        own: row.ownIdleMinutes !== null,
      },
      image: {
        id: row.imageId,
        // Only administrators see what an image of their own is called.
        name:
          image?.name ?? (bareImageId(row.imageId) || templateName || row.name),
        digest: row.imageDigest,
        selkiesVersion: row.selkiesVersion,
        updateAvailable: image !== undefined && !isImageOf(row, image),
      },
      files: { uploads: row.uploads, downloads: row.downloads },
      memoryMb: row.memoryMb,
      cpus: row.cpus,
      pull: this.status.operation(row.id)?.pull ?? null,
      problem: this.status.problem(row.id),
      lastViewedAt: row.lastViewedAt?.toISOString() ?? null,
      stopsAt: this.status.stopsAt(row.id)?.toISOString() ?? null,
      usedByWorkflow: this.status.isUsedByWorkflow(row.id),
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
    const read = await readEngine(this.localEngine, () =>
      this.containers.list(workspaceKind),
    );
    this.status.observed(since, read.data ?? null);
    return read;
  }
}
