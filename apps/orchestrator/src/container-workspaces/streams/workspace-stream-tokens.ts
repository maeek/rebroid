import { Inject, Injectable, Logger } from '@nestjs/common';
import type { WorkspaceStreamRights } from '@rebroid/core/contracts/container-workspace-streams';
import { getErrorMessage } from '../../common/error-message';
import { KeyedSerialQueue } from '../../common/keyed-serial-queue';
import { waitForOperation } from '../../common/wait-for-operation';
import {
  STREAM_RELAY,
  type StreamRelayPort,
  type WorkspaceStreamTarget,
  type WorkspaceTokens,
} from '../../stream-relay/contracts/stream-relay.port';
import { WorkspaceStreamMetrics } from './workspace-stream-metrics';

const withdrawTimeoutMs = 5_000;

interface TokenTable {
  target: WorkspaceStreamTarget;
  tokens: Map<string, WorkspaceTokens[string]>;
}

/**
 * The tokens that each workspace accepts streams with: one for every stream
 * that is open or opening, and never a ticket. Every write replaces the whole
 * table of a workspace, one write at a time, so a token that a failed write
 * left behind goes with the next one, before another stream opens. The
 * workspace ends the streams whose token a table leaves out, and no others.
 */
@Injectable()
export class WorkspaceStreamTokens {
  private readonly logger = new Logger(WorkspaceStreamTokens.name);
  private readonly tables = new Map<string, TokenTable>();
  private readonly writes = new KeyedSerialQueue<string>();

  constructor(
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
    private readonly metrics: WorkspaceStreamMetrics,
  ) {}

  /** Lets the token open a stream. Always `withdraw` it later, also after a failure: the workspace may have it. */
  admit(
    workspaceId: string,
    target: WorkspaceStreamTarget,
    token: string,
    { control }: WorkspaceStreamRights,
    signal: AbortSignal,
  ): Promise<void> {
    return this.add(
      workspaceId,
      target,
      token,
      { role: control ? 'controller' : 'viewer' },
      signal,
    );
  }

  /**
   * Keeps the mouse and keyboard of every stream away from the workspace, also
   * of those that open later, until the token is withdrawn. They go on showing
   * the screen. Always `withdraw` it later, as after `admit`.
   */
  holdInput(
    workspaceId: string,
    target: WorkspaceStreamTarget,
    token: string,
    signal: AbortSignal,
  ): Promise<void> {
    return this.add(
      workspaceId,
      target,
      token,
      { role: 'controller', holdsInput: true },
      signal,
    );
  }

  private add(
    workspaceId: string,
    target: WorkspaceStreamTarget,
    token: string,
    rights: WorkspaceTokens[string],
    signal: AbortSignal,
  ): Promise<void> {
    const write = this.writes.run(workspaceId, async () => {
      signal.throwIfAborted();
      const tokens: TokenTable['tokens'] =
        this.tables.get(workspaceId)?.tokens ?? new Map();
      tokens.set(token, rights);
      this.tables.set(workspaceId, { target, tokens });
      await this.write(workspaceId, signal);
    });
    return waitForOperation(write, signal);
  }

  /** `gone` says that the container no longer runs, so there is nobody to tell. Never rejects. */
  async withdraw(workspaceId: string, token: string, gone: boolean) {
    if (!this.tables.get(workspaceId)?.tokens.delete(token)) return;
    try {
      await this.writes.run(workspaceId, async () => {
        if (!gone)
          await this.write(workspaceId, AbortSignal.timeout(withdrawTimeoutMs));
      });
    } catch (error) {
      this.metrics.tokensNotWritten();
      this.logger.warn(
        `Could not tell container workspace ${workspaceId} that a stream ended: ${getErrorMessage(error)}`,
      );
    } finally {
      if (!this.tables.get(workspaceId)?.tokens.size)
        this.tables.delete(workspaceId);
    }
  }

  private async write(workspaceId: string, signal: AbortSignal) {
    const table = this.tables.get(workspaceId);
    if (!table) return;
    await this.relay.setWorkspaceTokens(
      table.target,
      Object.fromEntries(table.tokens),
      signal,
    );
  }
}
