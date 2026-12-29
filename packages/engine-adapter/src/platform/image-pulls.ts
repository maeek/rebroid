import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { EngineError } from '../contracts/engine-error';
import type { EngineImagePull } from '../contracts/engine-ports';
import { getErrorMessage } from '../engine/error-message';
import type { LocalEngine } from '../engine/local-engine';
import { engineLogger } from '../log';
import { engineFailure } from './engine-failure';

const maxActivePulls = 32;
const maxFinishedPulls = 128;

interface PullEvent {
  status?: string;
  error?: string;
  errorDetail?: { message?: string };
}

/** The image pulls of one engine. They live as long as this process. */
export class ImagePulls {
  private readonly logger = engineLogger(ImagePulls.name);
  private readonly active = new Map<string, EngineImagePull>();
  private readonly finished = new Map<string, EngineImagePull>();
  private readonly runs = new Map<string, Promise<void>>();

  constructor(private readonly engine: LocalEngine) {}

  /** Starts a pull, or joins the running one of the same image. */
  start(image: string) {
    for (const pull of this.active.values())
      if (pull.image === image) return { id: pull.id };
    if (this.active.size >= maxActivePulls)
      throw new EngineError('refused', 'Too many image pulls are active.');
    const pull: EngineImagePull = {
      id: randomUUID(),
      image,
      phase: 'queued',
      message: null,
    };
    this.active.set(pull.id, pull);
    this.runs.set(
      pull.id,
      this.run(pull).finally(() => this.runs.delete(pull.id)),
    );
    return { id: pull.id };
  }

  /** Pulls an image as `start` does, and answers when that has ended either way. */
  async finishedPull(image: string) {
    const { id } = this.start(image);
    await this.runs.get(id);
    return this.progress(id);
  }

  progress(id: string): EngineImagePull {
    const pull = this.active.get(id) ?? this.finished.get(id);
    if (!pull)
      throw new EngineError('not-found', 'Image pull job was not found.');
    return { ...pull };
  }

  private async run(pull: EngineImagePull) {
    try {
      await this.pull(pull);
      pull.phase = 'pulled';
    } catch (error) {
      this.logger.warn(
        `Image pull ${pull.id} failed: ${getErrorMessage(error, 'Unknown Docker error')}`,
      );
      pull.phase = 'failed';
      pull.message = failureMessage(error);
    } finally {
      this.active.delete(pull.id);
      this.finished.set(pull.id, pull);
      if (this.finished.size > maxFinishedPulls) {
        const [oldest] = this.finished.keys();
        this.finished.delete(oldest);
      }
    }
  }

  private pull(pull: EngineImagePull) {
    return this.engine.longOperation(
      'image_pull',
      `Pull image ${pull.image}`,
      async (docker, signal) => {
        pull.phase = 'contacting-registry';
        const stream = (await docker.pull(pull.image, {
          abortSignal: signal,
        })) as unknown as Readable;
        await new Promise<void>((resolve, reject) => {
          const abort = () => {
            reject(signal.reason as Error);
            stream.destroy();
          };
          if (signal.aborted) {
            abort();
            return;
          }
          signal.addEventListener('abort', abort, { once: true });
          // Docker answers 200 and reports a later failure in the stream.
          let failure: Error | undefined;
          docker.modem.followProgress(
            stream,
            (error) => {
              signal.removeEventListener('abort', abort);
              const ended = error ?? failure;
              if (ended) reject(ended);
              else resolve();
            },
            ({ status, error, errorDetail }: PullEvent) => {
              const message = errorDetail?.message || error;
              if (message) failure ??= new Error(message);
              else if (
                /^(Downloading|Extracting|Verifying Checksum)$/.test(
                  status ?? '',
                )
              )
                pull.phase = 'transferring-layers';
            },
          );
        });
      },
      undefined,
      { changesInventory: true, waitForCleanup: true },
    );
  }
}

const failureMessage = (error: unknown) => {
  const failure = engineFailure(error, {
    changes: true,
    missing:
      'The registry does not have this image, or it did not allow access to it.',
  });
  return failure instanceof EngineError && failure.kind !== 'failed'
    ? failure.message
    : 'The engine could not pull this image.';
};
