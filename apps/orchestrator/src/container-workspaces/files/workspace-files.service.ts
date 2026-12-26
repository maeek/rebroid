import { Inject, Injectable } from '@nestjs/common';
import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values';
import type { MachineFiles } from '@rebroid/core/contracts/machine-files';
import { zonedTime } from '../../common/zoned-time';
import {
  STREAM_RELAY,
  type StreamRelayPort,
  type WorkspaceFileContent,
} from '../../stream-relay/contracts/stream-relay.port';
import type { Caller } from '../scope/caller';
import {
  relayFailure,
  workspaceDownloadsOff,
} from '../streams/workspace-stream-errors';
import { WorkspaceStreamTargets } from '../streams/workspace-stream-targets';

/**
 * The folder that a running workspace shares, which its browser saves
 * downloads to. Web asks whether the account may take files out.
 */
@Injectable()
export class WorkspaceFilesService {
  constructor(
    private readonly targets: WorkspaceStreamTargets,
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
  ) {}

  async list(caller: Caller, id: string, path: string): Promise<MachineFiles> {
    const { target, timeZone } = await this.sharing(caller, id);
    const entries = await this.asked(
      this.relay.listWorkspaceFolder(target, path),
    );
    return {
      entries: entries
        .slice(0, machineFileLimits.entries)
        .map(({ name, isFolder, bytes, modified }) => ({
          name,
          kind: isFolder ? 'folder' : 'file',
          bytes,
          modifiedAt: zonedTime(modified, timeZone)?.toISOString() ?? null,
        })),
      truncated: entries.length > machineFileLimits.entries,
    };
  }

  async open(
    caller: Caller,
    id: string,
    path: string,
  ): Promise<WorkspaceFileContent> {
    const { target } = await this.sharing(caller, id);
    return this.asked(this.relay.openWorkspaceFile(target, path));
  }

  private async sharing(caller: Caller, id: string) {
    const live = await this.targets.reach(caller, id);
    if (!live.run.offers.downloads) throw workspaceDownloadsOff();
    return live;
  }

  private async asked<T>(answer: Promise<T>): Promise<T> {
    try {
      return await answer;
    } catch (error) {
      throw relayFailure(error, 'The container did not give the files.');
    }
  }
}
