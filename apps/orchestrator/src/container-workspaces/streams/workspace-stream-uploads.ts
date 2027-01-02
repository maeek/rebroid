import { BadRequestException } from '@nestjs/common';
import { machineFileLimits } from '@rebroid/core/contracts/machine-file-values';
import { type Readable, Transform } from 'node:stream';
import { errorBody } from '../../common/errors/error-body';
import { downloadsPathOf, maxUploadsAtOnce } from '../files/workspace-paths';
import {
  relayFailure,
  streamTicketRefused,
  tooManyUploads,
  uploadTooLarge,
} from './workspace-stream-errors';
import type {
  WorkspaceScreens,
  WorkspaceScreenTarget,
} from './workspace-screens.service';

const maxUploadBytes = machineFileLimits.workspaceUpload;

/** A file on its way from a browser. */
export interface StreamUpload {
  /** Where to put it, percent-encoded as the Selkies client sends it. */
  path: string | undefined;
  /** What the request says it has, when it does. */
  bytes: number | undefined;
  body: Readable;
  /** Aborts when the browser breaks the request off. */
  signal: AbortSignal;
}

/** What a header can carry, without control characters, also encoded ones. */
const isUploadPath = (path: string | undefined): path is string =>
  path !== undefined &&
  /^[\x21-\x7e]{1,1024}$/.test(path) &&
  !/%(?:[01][\da-f]|7f)/i.test(path);

const limited = (onBytes: (bytes: number) => void) => {
  let total = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      total += chunk.length;
      if (total > maxUploadBytes) return done(uploadTooLarge());
      onBytes(chunk.length);
      done(null, chunk);
    },
  });
};

/** The uploads of one open stream. They always go to Downloads. */
export class WorkspaceStreamUploads {
  private running = 0;

  constructor(
    private readonly screens: Pick<WorkspaceScreens, 'upload'>,
    private readonly target: WorkspaceScreenTarget,
    private readonly token: string,
    /** Ends with the stream. */
    private readonly signal: AbortSignal,
    private readonly onBytes: (bytes: number) => void,
    private readonly servesHome: boolean,
  ) {}

  /** Streams a file into the workspace. Fails with an HttpException, and leaves the rest of the body unread then. */
  async send({ path, bytes = 0, body, signal }: StreamUpload) {
    const folder = isUploadPath(path)
      ? downloadsPathOf(path, this.servesHome)
      : null;
    if (folder === null)
      throw new BadRequestException(
        errorBody('validation', 'The upload path is invalid.'),
      );
    if (bytes > maxUploadBytes) throw uploadTooLarge();
    if (this.running >= maxUploadsAtOnce) throw tooManyUploads();
    this.running += 1;
    const file = limited(this.onBytes);
    // The relay hears of it too, but only while it listens.
    file.on('error', () => undefined);
    try {
      await this.screens.upload(
        this.target,
        this.token,
        folder,
        body.pipe(file),
        AbortSignal.any([this.signal, signal]),
      );
    } catch (error) {
      throw this.signal.aborted
        ? streamTicketRefused()
        : relayFailure(error, 'The container did not take the file.');
    } finally {
      this.running -= 1;
      body.unpipe(file);
      file.destroy();
    }
  }
}
