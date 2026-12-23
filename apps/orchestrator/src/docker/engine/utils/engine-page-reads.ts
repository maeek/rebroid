import { getErrorMessage } from '../../../common/error-message';
import {
  isEngineUnavailable,
  markEngineUnavailable,
} from '../../../common/errors/engine-unavailable';

/** A page read that takes longer than this has the engine asked whether it answers at all. */
export const patienceMs = 1_000;
/**
 * How long the engine may take for its lightest answer. The web gives up on a read after 10 seconds, so an engine
 * that needs longer than this could not have filled a page either.
 */
export const pingTimeoutMs = 5_000;
/** The pause between two pings while the engine does not answer. */
export const recheckMs = 2_000;

const noAnswer = 'The container engine does not answer.';

/** Any HTTP answer, also an error, means that the engine is there. */
const isAnswer = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  'statusCode' in error &&
  typeof error.statusCode === 'number';

/**
 * Remembers that the engine does not answer, so that lists and pages do not each wait for it again. Only a ping
 * decides that, never a slow read. It is sent past the read queue, because a full queue says nothing about the
 * engine. While the engine is silent it is asked again every few seconds.
 */
export class EnginePageReads {
  /** Why the engine counts as silent, or null while it answers. */
  private silence: string | null = null;
  private checking = false;
  private stopped = false;
  private recheck?: NodeJS.Timeout;
  private readonly waiting = new Set<() => void>();

  constructor(
    private readonly ping: (signal: AbortSignal) => Promise<unknown>,
  ) {}

  async read<T>(load: () => Promise<T>): Promise<T> {
    if (this.silence !== null) throw this.silentError();
    let release!: () => void;
    const silent = new Promise<never>((_, reject) => {
      release = () => reject(this.silentError());
    });
    this.waiting.add(release);
    const timer = setTimeout(() => void this.check(), patienceMs);
    timer.unref();
    try {
      return await Promise.race([load(), silent]);
    } catch (error) {
      if (this.silence === null && isEngineUnavailable(error))
        void this.check();
      throw error;
    } finally {
      clearTimeout(timer);
      this.waiting.delete(release);
    }
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.recheck);
  }

  private async check() {
    if (this.checking || this.stopped) return;
    this.checking = true;
    clearTimeout(this.recheck);
    this.silence = await this.findSilence();
    this.checking = false;
    if (this.silence === null || this.stopped) return;
    for (const release of this.waiting) release();
    this.recheck = setTimeout(() => void this.check(), recheckMs);
    this.recheck.unref();
  }

  private async findSilence() {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(noAnswer));
        controller.abort();
      }, pingTimeoutMs);
      timer.unref();
    });
    try {
      await Promise.race([this.ping(controller.signal), late]);
      return null;
    } catch (error) {
      return isAnswer(error) ? null : getErrorMessage(error, noAnswer);
    } finally {
      clearTimeout(timer);
    }
  }

  private silentError() {
    const error = new Error(this.silence ?? noAnswer);
    markEngineUnavailable(error);
    return error;
  }
}
