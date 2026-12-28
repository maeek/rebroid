import { StringDecoder } from 'node:string_decoder';

const maxBufferedEventBytes = 1024 * 1024;
const retryBaseMs = 1_000;
const retryMaxMs = 30_000;
/** A stream that lived this long resets the retry backoff. */
const stableStreamMs = 5_000;

type EngineEventStreamOwner = {
  /** The stream is up. An owner that waits before it acts asks `isOpen` again. */
  opened(isOpen: () => boolean): void;
  /** One event as Docker sent it, never empty and not parsed. */
  line(text: string): void;
  /** The stream broke or was refused, and is tried again. `failures` counts since one last stayed up. */
  lost(reason: string, failures: number): void;
};

/**
 * Follows the Docker events stream line by line and subscribes again with a
 * growing delay when it ends. After `stop` the owner hears nothing more.
 */
export class EngineEventStream {
  private controller?: AbortController;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private failures = 0;

  constructor(
    private readonly open: (
      signal: AbortSignal,
    ) => Promise<NodeJS.ReadableStream>,
    private readonly owner: EngineEventStreamOwner,
  ) {}

  start() {
    if (this.controller) return;
    this.controller = new AbortController();
    void this.connect(this.controller.signal);
  }

  stop() {
    this.controller?.abort();
    this.controller = undefined;
    clearTimeout(this.retryTimer);
    this.retryTimer = undefined;
  }

  private async connect(signal: AbortSignal) {
    let stream: NodeJS.ReadableStream;
    try {
      stream = await this.open(signal);
    } catch (error) {
      this.retry(signal, error);
      return;
    }
    if (signal.aborted) {
      destroy(stream);
      return;
    }

    const connectedAt = performance.now();
    const decoder = new StringDecoder('utf8');
    let buffered = '';
    let ended = false;
    const finish = (error?: unknown) => {
      if (ended) return;
      ended = true;
      signal.removeEventListener('abort', onAbort);
      stream.removeListener('data', onData);
      destroy(stream);
      if (signal.aborted) return;
      if (performance.now() - connectedAt >= stableStreamMs) this.failures = 0;
      this.retry(signal, error);
    };
    const onAbort = () => finish();
    const onData = (chunk: Buffer | string) => {
      buffered += typeof chunk === 'string' ? chunk : decoder.write(chunk);
      let newline = buffered.indexOf('\n');
      while (newline !== -1) {
        const text = buffered.slice(0, newline).trim();
        buffered = buffered.slice(newline + 1);
        if (text) this.owner.line(text);
        newline = buffered.indexOf('\n');
      }
      // A stream that never sends a newline cannot be trusted to report changes.
      if (buffered.length > maxBufferedEventBytes) {
        finish(new Error('Docker events stream sent an oversized event.'));
      }
    };
    stream.on('data', onData);
    stream.once('error', finish);
    stream.once('end', () => finish());
    stream.once('close', () => finish());
    signal.addEventListener('abort', onAbort, { once: true });
    this.owner.opened(() => !ended);
  }

  private retry(signal: AbortSignal, error?: unknown) {
    if (signal.aborted) return;
    this.failures += 1;
    this.owner.lost(
      error instanceof Error ? error.message : 'the stream ended',
      this.failures,
    );
    const delay = Math.min(
      retryMaxMs,
      retryBaseMs * 2 ** Math.min(this.failures - 1, 5),
    );
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined;
      if (!signal.aborted) void this.connect(signal);
    }, delay);
    this.retryTimer.unref?.();
  }
}

function destroy(stream: NodeJS.ReadableStream) {
  const destroyable = stream as NodeJS.ReadableStream & {
    destroy?: () => void;
  };
  destroyable.destroy?.();
}
