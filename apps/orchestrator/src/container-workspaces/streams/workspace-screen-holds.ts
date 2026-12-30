import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { getErrorMessage } from '../../common/error-message';
import {
  STREAM_RELAY,
  StreamRelayError,
  type StreamRelayPort,
  type WorkspaceStreamTarget,
} from '../../stream-relay/contracts/stream-relay.port';
import { ContainerWorkspacesService } from '../lifecycle/container-workspaces.service';
import {
  type WorkspaceChange,
  WorkspaceChanges,
} from '../lifecycle/workspace-changes';
import { WorkspaceStatus } from '../lifecycle/workspace-status';
import { pngSizeOf } from './png-size';
import {
  type ScreenSize,
  WorkspaceSizeRequests,
} from './workspace-size-requests';
import { newStreamSecret } from './workspace-stream-ticket';
import { WorkspaceStreamTokens } from './workspace-stream-tokens';

/** How often a run says that it uses its workspace. */
const viewedEveryMs = 30_000;

interface Hold {
  size: ScreenSize;
  end: (gone: boolean) => Promise<void>;
}

/** A hold as the one who took it sees it. */
export interface ScreenHold {
  /** Also after the workspace stopped, which ends every hold. */
  isOver(): boolean;
  /** Never rejects. */
  release(): Promise<void>;
}

/** What the browser's end of a stream may send while its workspace may be held. */
export interface StreamGate {
  /** What to send in place of a text message of the page. Null for nothing. */
  pass(message: Buffer): Buffer | string | null;
  /** Calls `send` with what the page asked for during a hold, once that is over. Returns how to stop. */
  onFreed(send: (message: string) => void): () => void;
}

/**
 * The screens that workflows use. While one is held, people see it and cannot
 * use it: the workspace ignores their mouse and keyboard, and Rebroid does not
 * pass on what would change its size, so that a click lands where the picture
 * before it showed. It also counts as watched, so it is not stopped as unused.
 */
@Injectable()
export class WorkspaceScreenHolds implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkspaceScreenHolds.name);
  /** More than one while a canceled run gives back what the next one already has. */
  private readonly holds = new Map<string, Set<Hold>>();
  private readonly listeners = new Map<string, Set<() => void>>();
  private stopFollowing: () => void = () => undefined;

  constructor(
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
    private readonly tokens: WorkspaceStreamTokens,
    private readonly workspaces: ContainerWorkspacesService,
    private readonly changes: WorkspaceChanges,
    private readonly status: WorkspaceStatus,
  ) {}

  onModuleInit() {
    this.stopFollowing = this.changes.subscribe((change) =>
      this.follow(change),
    );
  }

  onModuleDestroy() {
    this.stopFollowing();
  }

  /**
   * Holds the screen of a running workspace until it is released or the
   * workspace stops. Fails with a StreamRelayError, and then holds nothing.
   */
  async hold(
    workspaceId: string,
    target: WorkspaceStreamTarget,
    signal: AbortSignal,
  ): Promise<ScreenHold> {
    const token = newStreamSecret();
    const giveBack = (gone = false) =>
      this.tokens.withdraw(workspaceId, token, gone);
    let size: ScreenSize | null;
    try {
      await this.tokens.holdInput(workspaceId, target, token, signal);
      const picture = await this.relay.screenshotOfWorkspace(target, signal);
      size = pngSizeOf(picture);
      if (!size) throw new StreamRelayError('upstream_refused');
    } catch (error) {
      await giveBack();
      throw error;
    }
    const held = this.holds.get(workspaceId) ?? new Set();
    let isOver = false;
    const end = async (gone: boolean) => {
      if (isOver) return;
      isOver = true;
      held.delete(hold);
      if (!held.size) {
        this.holds.delete(workspaceId);
        this.show(workspaceId, false);
        for (const tell of this.listeners.get(workspaceId) ?? []) tell();
      }
      stopUsing();
      await giveBack(gone);
    };
    const hold = { size, end };
    this.holds.set(workspaceId, held.add(hold));
    this.show(workspaceId, true);
    const stopUsing = this.keepInUse(workspaceId);
    return { isOver: () => isOver, release: () => end(false) };
  }

  /**
   * Counts the workspace as watched, so that it is not stopped as unused, until
   * the returned function is called. Its idle time starts again then. Calling
   * it again does nothing.
   */
  keepInUse(workspaceId: string): () => void {
    void this.markViewed(workspaceId);
    const using = setInterval(
      () => void this.markViewed(workspaceId),
      viewedEveryMs,
    );
    using.unref();
    let isInUse = true;
    return () => {
      if (!isInUse) return;
      isInUse = false;
      clearInterval(using);
      void this.markViewed(workspaceId);
    };
  }

  /** The gate of one stream. */
  gateFor(workspaceId: string): StreamGate {
    const requests = new WorkspaceSizeRequests();
    return {
      pass: (message) =>
        requests.pass(message, this.sizeWhileHeld(workspaceId)),
      onFreed: (send) => {
        const tell = () => requests.takeWithheld().forEach(send);
        const listeners = this.listeners.get(workspaceId) ?? new Set();
        this.listeners.set(workspaceId, listeners.add(tell));
        return () => {
          listeners.delete(tell);
          if (!listeners.size) this.listeners.delete(workspaceId);
        };
      },
    };
  }

  private follow(change: WorkspaceChange) {
    const id = change.kind === 'removed' ? change.id : change.workspace.id;
    // `unknown` is an engine that does not answer, which says nothing about the container.
    if (
      change.kind === 'changed' &&
      ['running', 'unknown'].includes(change.workspace.state)
    )
      return;
    for (const { end } of [...(this.holds.get(id) ?? [])]) void end(true);
  }

  /** Says beside the screen that a workflow uses it. */
  private show(workspaceId: string, used: boolean) {
    if (this.status.isUsedByWorkflow(workspaceId) === used) return;
    this.status.setUsedByWorkflow(workspaceId, used);
    void this.changes.publish(workspaceId);
  }

  private sizeWhileHeld(workspaceId: string): ScreenSize | null {
    const [hold] = this.holds.get(workspaceId) ?? [];
    return hold?.size ?? null;
  }

  private async markViewed(workspaceId: string) {
    try {
      await this.workspaces.markViewed(workspaceId);
    } catch (error) {
      this.logger.warn(
        `Could not note that container workspace ${workspaceId} is used by a workflow: ${getErrorMessage(error)}`,
      );
    }
  }
}
