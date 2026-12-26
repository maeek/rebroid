import { Inject, Injectable } from '@nestjs/common';
import type { WorkspaceScreenshot } from '@rebroid/core/contracts/container-workspaces';
import sharp from 'sharp';
import { imagePixelLimit } from '../../common/image-data-url';
import {
  STREAM_RELAY,
  StreamRelayError,
  type StreamRelayPort,
  type WorkspaceStreamTarget,
} from '../../stream-relay/contracts/stream-relay.port';
import type { Caller } from '../scope/caller';
import { relayFailure } from '../streams/workspace-stream-errors';
import { WorkspaceStreamTargets } from '../streams/workspace-stream-targets';

/** The longest side of the picture. */
const maxSide = 640;

/** Small pictures of the screens of running workspaces, for lists. Taking one is not watching the workspace. */
@Injectable()
export class WorkspaceScreenshotsService {
  /** Those on their way, by the container, which several viewers share. */
  private readonly taking = new Map<string, Promise<WorkspaceScreenshot>>();

  constructor(
    private readonly targets: WorkspaceStreamTargets,
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
  ) {}

  async take(caller: Caller, id: string): Promise<WorkspaceScreenshot> {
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
      const { data, info } = await this.resized(png);
      return {
        pngBase64: data.toString('base64'),
        width: info.width,
        height: info.height,
      };
    } catch (error) {
      throw relayFailure(error, 'The container did not show its screen.');
    }
  }

  private async resized(png: Buffer) {
    try {
      return await sharp(png, { limitInputPixels: imagePixelLimit })
        .resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true })
        .png({ palette: true })
        .toBuffer({ resolveWithObject: true });
    } catch (cause) {
      // What the container sent is no picture.
      throw new StreamRelayError('upstream_refused', { cause });
    }
  }
}
