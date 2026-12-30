import { Inject, Injectable } from '@nestjs/common';
import type { ScreenPreview } from '@rebroid/core/contracts/shared-answers';
import { screenPreviewOf } from '../../common/screen-preview';
import { ScreenPreviewCache } from '../../common/screen-preview-cache';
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
  /** By the container, so a workspace that started again shows its new screen. */
  private readonly previews = new ScreenPreviewCache();

  constructor(
    private readonly targets: WorkspaceStreamTargets,
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
  ) {}

  async take(caller: Caller, id: string): Promise<ScreenPreview> {
    const { run, target } = await this.targets.reach(caller, id);
    return this.previews.read(run.containerId, () => this.shrunk(target));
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
