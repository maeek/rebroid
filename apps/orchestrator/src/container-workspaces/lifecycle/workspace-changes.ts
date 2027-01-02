import { Injectable, Logger } from '@nestjs/common';
import type { ContainerWorkspace as ContainerWorkspaceView } from '@rebroid/core/contracts/container-workspaces';
import { getErrorMessage } from '../../common/error-message';
import { SerialQueue } from '../../common/serial-queue';
import type { ContainerWorkspace } from '../persistence/container-workspace.entity';
import { ContainerWorkspacesRepository } from '../persistence/container-workspaces.repository';
import { WorkspaceViews } from './workspace-views';

export type WorkspaceChange =
  | { kind: 'changed'; workspace: ContainerWorkspaceView }
  | { kind: 'removed'; id: string };

const toldOf = ({ state, server }: ContainerWorkspaceView) =>
  `${state} on ${server.id} ${server.state}`;

/** Tells the rest of this process about each change of a workspace, in order and after it is saved. */
@Injectable()
export class WorkspaceChanges {
  private readonly logger = new Logger(WorkspaceChanges.name);
  private readonly listeners = new Set<(change: WorkspaceChange) => void>();
  private readonly queue = new SerialQueue();
  private readonly toldStates = new Map<string, string>();

  constructor(
    private readonly workspaces: ContainerWorkspacesRepository,
    private readonly views: WorkspaceViews,
  ) {}

  /** Returns what removes the listener. */
  subscribe(listener: (change: WorkspaceChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Reads the workspace and tells how it is now. */
  publish(id: string): Promise<void> {
    return this.queue.run(async () => {
      try {
        const row = await this.workspaces.find(id);
        if (row)
          this.tell({ kind: 'changed', workspace: this.views.view(row) });
        else this.tell({ kind: 'removed', id });
      } catch (error) {
        this.logger.warn(
          `Could not publish container workspace ${id}: ${getErrorMessage(error)}`,
        );
      }
    });
  }

  /** Publishes those whose state, or that of their server, is no longer the one last told, as after a read of the engine. */
  async publishNewStates(rows: readonly ContainerWorkspace[]) {
    for (const row of rows)
      if (this.toldStates.get(row.id) !== toldOf(this.views.view(row)))
        await this.publish(row.id);
  }

  private tell(change: WorkspaceChange) {
    if (change.kind === 'changed')
      this.toldStates.set(change.workspace.id, toldOf(change.workspace));
    else this.toldStates.delete(change.id);
    for (const listener of this.listeners) listener(change);
  }
}
