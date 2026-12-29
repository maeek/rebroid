import { Inject, Injectable } from '@nestjs/common';
import type { ScreenPreview } from '@rebroid/core/contracts/shared-answers';
import { screenPreviewOf } from '../../common/screen-preview';
import {
  STREAM_RELAY,
  StreamRelayError,
  type StreamRelayPort,
  type WorkspaceStreamTarget,
} from '../../stream-relay/contracts/stream-relay.port';
import type { Caller } from '../scope/caller';
import { relayFailure } from '../streams/workspace-stream-errors';
import { WorkspaceStreamTargets } from '../streams/workspace-stream-targets';

/** Small pictures of the screens of running workspaces, for lists. Taking one is not watching the workspace. */
@Injectable()
export class WorkspaceScreenshotsService {
  /** Those on their way, by the container, which several viewers share. */
  private readonly taking = new Map<string, Promise<ScreenPreview>>();

  constructor(
    private readonly targets: WorkspaceStreamTargets,
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
  ) {}

  async take(caller: Caller, id: string): Promise<ScreenPreview> {
    const { run, target } = await this.targets.reach(caller, id);
    const known = this.taking.get(run.containerId);
    if (known) return known;
    const taken = this.shrunk(target).finally(() =>
      this.taking.delete(run.containerId),
    );
    this.taking.set(run.containerId, taken);
    return taken;
  }

  private async shrunk(target: WorkspaceStreamTarget) {
    try {
      const png = await this.relay.screenshotOfWorkspace(target);
      return await screenPreviewOf(png, 'desktop').catch((cause: unknown) => {
        // What the container sent is no picture.
        throw new StreamRelayError('upstream_refused', { cause });
      });
    } catch (error) {
      throw relayFailure(error, 'The container did not show its screen.');
    }
  }
}
