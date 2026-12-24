import {
  BadGatewayException,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { type Readable, Transform } from 'node:stream';
import { errorBody } from '../../common/errors/error-body';
import {
  StreamRelayError,
  type StreamRelayPort,
} from '../../stream-relay/contracts/stream-relay.port';
import {
  streamTicketRefused,
  tooManyUploads,
  uploadTooLarge,
} from './workspace-stream-errors';

export const maxUploadBytes = 64 * 1024 ** 2;
const maxUploadsAtOnce = 4;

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

const failureOf = (error: unknown) => {
  if (!(error instanceof StreamRelayError)) return error;
  return error.code === 'busy'
    ? new ServiceUnavailableException(
        errorBody('unavailable', 'The stream relay is busy.', {
          retryable: true,
        }),
        { cause: error },
      )
    : new BadGatewayException(
        errorBody('upstream_error', 'The container did not take the file.'),
        { cause: error },
      );
};

/** The uploads of one open stream. */
export class WorkspaceStreamUploads {
  private running = 0;

  constructor(
    private readonly relay: Pick<StreamRelayPort, 'uploadToWorkspace'>,
    private readonly address: string,
    private readonly token: string,
    /** Ends with the stream. */
    private readonly signal: AbortSignal,
    private readonly onBytes: (bytes: number) => void,
  ) {}

  /** Streams a file into the workspace. Fails with an HttpException, and leaves the rest of the body unread then. */
  async send({ path, bytes = 0, body, signal }: StreamUpload) {
    if (!isUploadPath(path))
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
      await this.relay.uploadToWorkspace(
        this.address,
        this.token,
        path,
        body.pipe(file),
        AbortSignal.any([this.signal, signal]),
      );
    } catch (error) {
      throw this.signal.aborted ? streamTicketRefused() : failureOf(error);
    } finally {
      this.running -= 1;
      body.unpipe(file);
      file.destroy();
    }
  }
}
