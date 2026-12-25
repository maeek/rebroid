import { Inject, Injectable } from '@nestjs/common';
import {
  MANAGED_CONTAINERS,
  type ManagedContainersPort,
} from '../../docker/contracts/managed-containers.port';
import type { WorkspaceStreamTarget } from '../../stream-relay/contracts/stream-relay.port';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import { WorkspaceStatus } from '../lifecycle/workspace-status';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { masterTokenOf } from '../runtime/workspace-container-spec';
import { type Caller, canSeeWorkspace } from '../scope/caller';
import { workspaceOwner } from '../workspace-kind';
import { workspaceNotRunning } from './workspace-stream-errors';
import type { StreamSession, WorkspaceRun } from './workspace-stream-session';

/** The run of a workspace that a stream shows, and where its Selkies server is. */
@Injectable()
export class WorkspaceStreamTargets {
  constructor(
    private readonly workspaces: ContainerWorkspacesService,
    private readonly rows: ContainerWorkspacesRepository,
    private readonly status: WorkspaceStatus,
    @Inject(MANAGED_CONTAINERS)
    private readonly containers: ManagedContainersPort,
  ) {}

  /** The workspace and its run. Fails unless the caller may see it and it runs. */
  async forCaller(
    caller: Caller,
    id: string,
  ): Promise<WorkspaceRun & { workspaceId: string }> {
    const row = await this.workspaces.visible(caller, id);
    const live = await this.live(row);
    if (!live) throw workspaceNotRunning();
    return { workspaceId: row.id, ...live.run };
  }

  /** Where to open a ticket's stream now, or why it no longer can be. */
  async forSession(
    session: StreamSession,
  ): Promise<WorkspaceStreamTarget | 'machine_stopped' | 'revoked'> {
    const row = await this.rows.find(session.workspaceId);
    if (!row) return 'machine_stopped';
    if (!canSeeWorkspace(session, row.ownerUserId)) return 'revoked';
    const live = await this.live(row);
    return live?.run.containerId === session.containerId &&
      live.run.startedAt === session.startedAt
      ? live.target
      : 'machine_stopped';
  }

  /** Null unless the container that Rebroid started and protected runs. A silent engine is an error. */
  private async live(
    row: ContainerWorkspace,
  ): Promise<{ run: WorkspaceRun; target: WorkspaceStreamTarget } | null> {
    const change = this.status.operation(row.id);
    if (change && change.kind !== 'settling') return null;
    if (row.reservation || row.desiredState !== 'running') return null;
    const state = await this.containers.inspect(workspaceOwner(row.id));
    if (!state?.running || state.containerId !== row.containerId) return null;
    const masterToken = masterTokenOf(state.env);
    if (!masterToken) return null;
    const { containerId, startedAt } = state;
    const { clipboard, uploads } = row;
    return {
      run: { containerId, startedAt, offers: { clipboard, uploads } },
      target: { address: row.address, masterToken },
    };
  }
}
