import { Injectable, Logger } from '@nestjs/common';
import type { ContainerWorkspaceEvent } from '@rebroid/core/contracts/container-workspaces';
import type {
  BrowserFeed,
  BrowserGrant,
} from '../../browser-events/contracts/browser-feed.port';
import { getErrorMessage } from '../../common/error-message';
import { WorkspaceChanges } from '../lifecycle/workspace-changes';
import { WorkspaceViews } from '../lifecycle/workspace-views';
import { canSeeWorkspace } from '../scope/caller';
import { CONTAINER_WORKSPACES_FEATURE } from '../workspace-kind';

/** The workspaces an account sees, on the console's live stream. */
@Injectable()
export class ContainerWorkspaceFeed implements BrowserFeed {
  readonly feature = CONTAINER_WORKSPACES_FEATURE;
  private readonly logger = new Logger(ContainerWorkspaceFeed.name);

  constructor(
    private readonly changes: WorkspaceChanges,
    private readonly views: WorkspaceViews,
  ) {}

  open({ userId, scope }: BrowserGrant, send: (event: object) => void) {
    const caller = { userId, scope };
    const told = new Set<string>();
    let closed = false;
    let loading = true;
    let outdated = false;
    const tell = (event: ContainerWorkspaceEvent) => send(event);

    const unsubscribe = this.changes.subscribe((change) => {
      if (loading) {
        outdated = true;
        return;
      }
      if (change.kind === 'changed') {
        const { workspace } = change;
        if (!canSeeWorkspace(caller, workspace.ownerUserId)) return;
        told.add(workspace.id);
        tell({ kind: 'container-workspace', workspace });
      } else if (told.delete(change.id)) {
        // An id that this account never saw is not told.
        tell({ kind: 'container-workspace-removed', id: change.id });
      }
    });

    const load = async () => {
      let answer: Awaited<ReturnType<WorkspaceViews['list']>>;
      do {
        // A change during the read may be missing from it.
        outdated = false;
        answer = await this.views.list(caller);
      } while (outdated && !closed);
      loading = false;
      if (closed) return;
      for (const { id } of answer.workspaces) told.add(id);
      tell({ kind: 'container-workspaces', ...answer });
    };
    void load().catch((error: unknown) => {
      this.logger.warn(
        `Could not read the container workspaces for the live stream: ${getErrorMessage(error)}`,
      );
      // The changes still say what happens from here on.
      loading = false;
    });

    return () => {
      closed = true;
      unsubscribe();
    };
  }
}
