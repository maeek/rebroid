import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { workspaceDownloadsFolder } from '@rebroid/core/contracts/container-workspace-values';
import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values';
import type {
  MachineFiles,
  MachineUpload,
  MachineUploadQuery,
} from '@rebroid/core/contracts/machine-files';
import { errorBody } from '../../common/errors/error-body';
import {
  consumeSingleFileUpload,
  type MultipartUploadRequest,
} from '../../common/http-upload';
import { byKindAndName, numberedName } from '../../common/machine-file-names';
import { zonedTime } from '../../common/zoned-time';
import {
  STREAM_RELAY,
  StreamRelayError,
  type StreamRelayPort,
  type WorkspaceFileContent,
} from '../../stream-relay/contracts/stream-relay.port';
import type { Caller } from '../scope/caller';
import {
  relayFailure,
  streamUploadsOff,
  tooManyUploads,
  uploadTooLarge,
  workspaceDownloadsOff,
  workspaceFolderClosed,
} from '../streams/workspace-stream-errors';
import {
  type LiveWorkspace,
  WorkspaceStreamTargets,
} from '../streams/workspace-stream-targets';
import {
  encodedPath,
  maxUploadsAtOnce,
  servedPathOf,
  topFolderOf,
} from './workspace-paths';

const incomplete = () =>
  new BadRequestException(errorBody('validation', 'The file is incomplete.'));

const isMissing = (error: unknown) =>
  error instanceof StreamRelayError && error.code === 'not_found';

/**
 * The home folder of a running workspace, or its Downloads folder alone. Paths
 * are below the home folder either way. Web asks whether the account may
 * control the screen.
 */
@Injectable()
export class WorkspaceFilesService {
  /** How many files are on their way to each workspace, and the paths they will have. */
  private readonly uploads = new Map<
    string,
    { count: number; readonly paths: Set<string> }
  >();

  constructor(
    private readonly targets: WorkspaceStreamTargets,
    @Inject(STREAM_RELAY) private readonly relay: StreamRelayPort,
  ) {}

  async list(caller: Caller, id: string, path: string): Promise<MachineFiles> {
    const live = await this.giving(caller, id);
    const top = topFolderOf(caller.userId, live);
    const found = await this.entriesOf(live, top, path);
    const entries = found
      .map(({ name, isFolder, bytes, modified }) => ({
        name,
        kind: isFolder ? ('folder' as const) : ('file' as const),
        bytes,
        modifiedAt: zonedTime(modified, live.timeZone)?.toISOString() ?? null,
      }))
      .sort(byKindAndName);
    return {
      entries: entries.slice(0, machineFileLimits.entries),
      truncated: entries.length > machineFileLimits.entries,
      ...(top && { root: top }),
    };
  }

  async open(
    caller: Caller,
    id: string,
    path: string,
  ): Promise<WorkspaceFileContent> {
    const live = await this.giving(caller, id);
    const top = topFolderOf(caller.userId, live);
    return this.asked(
      this.relay.openWorkspaceFile(live.target, this.served(live, top, path)),
    );
  }

  /** Writes the file of a multipart request to a folder. One that is cut off or too large leaves nothing there. */
  async upload(
    caller: Caller,
    id: string,
    { path, name }: MachineUploadQuery,
    request: MultipartUploadRequest,
  ): Promise<MachineUpload> {
    const live = await this.targets.reach(caller, id);
    if (!live.run.offers.uploads) throw streamUploadsOff();
    const top = topFolderOf(caller.userId, live);
    const folder = this.served(live, top, path);
    const uploads = this.uploadsOf(id);
    if (uploads.count >= maxUploadsAtOnce) throw tooManyUploads();
    uploads.count += 1;
    const pathOf = (free: string) => (folder ? `${folder}/${free}` : free);
    let free = name;
    let reserved: string | null = null;
    try {
      // Without downloads the container does not say what it has, and replaces a file of the same name.
      if (live.run.offers.downloads) {
        const entries = await this.entriesOf(live, top, path);
        const taken = new Set(entries.map((entry) => entry.name));
        for (
          let number = 1;
          taken.has(free) || uploads.paths.has(pathOf(free));
          number += 1
        )
          free = numberedName(name, number);
      }
      reserved = pathOf(free);
      uploads.paths.add(reserved);
      await consumeSingleFileUpload({
        request,
        fieldName: 'file',
        maxBytes: machineFileLimits.workspaceUpload,
        missingError: incomplete,
        canceledError: incomplete,
        limitError: uploadTooLarge,
        consume: (body) =>
          this.asked(
            this.relay.uploadToWorkspace(
              live.target.address,
              live.target.masterToken,
              encodedPath(pathOf(free)),
              body,
            ),
            'The container did not take the file.',
          ),
      });
      return { name: free };
    } finally {
      // Another upload may hold the name that this one never got to.
      if (reserved !== null) uploads.paths.delete(reserved);
      uploads.count -= 1;
      if (uploads.count === 0) this.uploads.delete(id);
    }
  }

  private uploadsOf(id: string) {
    const uploads = this.uploads.get(id) ?? { count: 0, paths: new Set() };
    this.uploads.set(id, uploads);
    return uploads;
  }

  private async giving(caller: Caller, id: string) {
    const live = await this.targets.reach(caller, id);
    if (!live.run.offers.downloads) throw workspaceDownloadsOff();
    return live;
  }

  private served({ run }: LiveWorkspace, top: string, path: string) {
    const served = servedPathOf(path, top, run);
    if (served === null) throw workspaceFolderClosed();
    return served;
  }

  private entriesOf(live: LiveWorkspace, top: string, path: string) {
    const listing = this.relay.listWorkspaceFolder(
      live.target,
      this.served(live, top, path),
    );
    return this.asked(
      // Nothing makes this folder until the first file goes there.
      path === workspaceDownloadsFolder
        ? listing.catch((error: unknown) => {
            if (isMissing(error)) return [];
            throw error;
          })
        : listing,
    );
  }

  private async asked<T>(
    answer: Promise<T>,
    message = 'The container did not give the files.',
  ): Promise<T> {
    try {
      return await answer;
    } catch (error) {
      throw relayFailure(error, message);
    }
  }
}
