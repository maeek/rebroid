import { StringDecoder } from 'node:string_decoder';

export type DockerInventoryTopic = 'container' | 'image' | 'network' | 'volume';

export const dockerInventoryTopics: readonly DockerInventoryTopic[] = [
  'container',
  'image',
  'network',
  'volume',
];

/** Container actions that never change what a container list returns. */
const ignoredContainerActions = new Set([
  'attach',
  'detach',
  'resize',
  'top',
  'export',
  'archive-path',
  'extract-to-dir',
  'copy',
]);

const maxBufferedEventBytes = 1024 * 1024;
const retryBaseMs = 1_000;
const retryMaxMs = 30_000;
/** A stream that lived this long resets the retry backoff. */
const stableStreamMs = 5_000;

/** Container actions after which its mounted volumes may hold different data. */
const lifecycleContainerActions = new Set(['start', 'die']);

/** A container started or stopped. Labels come from the event, when Docker sends them. */
export type DockerContainerLifecycleEvent = {
  id: string;
  action: 'start' | 'die';
  labels: Record<string, string>;
};

type Logger = {
  log(message: string): void;
  warn(message: string): void;
};

/**
 * Follows the Docker events stream and counts changes per topic, so cached
 * inventory can tell whether Docker changed since it was read.
 *
 * The daemon drops events for a slow listener and keeps only a short history,
 * so a missed event is possible. Every (re)subscription starts a new epoch that
 * invalidates all earlier reads, and callers bound how long a watched read lives.
 */
export class DockerInventoryEvents {
  private epoch = 0;
  private watching = false;
  private readonly generations: Record<DockerInventoryTopic, number> = {
    container: 0,
    image: 0,
    network: 0,
    volume: 0,
  };
  private controller?: AbortController;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  private outage = false;

  constructor(
    private readonly open: (
      signal: AbortSignal,
    ) => Promise<NodeJS.ReadableStream>,
    private readonly logger: Logger,
    private readonly onContainerLifecycle?: (
      event: DockerContainerLifecycleEvent,
    ) => void,
  ) {}

  get isWatching() {
    return this.watching;
  }

  /**
   * Identifies the Docker state for the topics while subscribed. It changes when
   * an event for one of them arrives or the subscription restarts, and is null
   * while not subscribed, when callers fall back to time-based expiry.
   */
  version(topics: readonly DockerInventoryTopic[]) {
    if (!this.watching) return null;
    return [this.epoch, ...topics.map((topic) => this.generations[topic])].join(
      ':',
    );
  }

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
    this.setWatching(false);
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

    if (this.outage) {
      this.outage = false;
      this.logger.log(
        'Docker events stream resumed; inventory is watched again.',
      );
    }
    const connectedAt = performance.now();
    this.setWatching(true);

    const decoder = new StringDecoder('utf8');
    let buffered = '';
    let ended = false;
    const finish = (error?: unknown) => {
      if (ended) return;
      ended = true;
      if (performance.now() - connectedAt >= stableStreamMs) this.failures = 0;
      stream.removeListener('data', onData);
      this.setWatching(false);
      destroy(stream);
      this.retry(signal, error);
    };
    const onData = (chunk: Buffer | string) => {
      buffered += typeof chunk === 'string' ? chunk : decoder.write(chunk);
      let newline = buffered.indexOf('\n');
      while (newline !== -1) {
        this.apply(buffered.slice(0, newline));
        buffered = buffered.slice(newline + 1);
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
  }

  private apply(line: string) {
    const text = line.trim();
    if (!text) return;
    let event: unknown;
    try {
      event = JSON.parse(text);
    } catch {
      // An unreadable event may describe any change.
      this.invalidateAll();
      return;
    }
    if (!event || typeof event !== 'object') return;
    const record = event as Record<string, unknown>;
    const type = record.Type ?? record.type;
    const action = record.Action ?? record.status;
    if (type === 'container') {
      if (
        typeof action === 'string' &&
        (action.startsWith('exec_') || ignoredContainerActions.has(action))
      ) {
        return;
      }
      this.generations.container += 1;
      this.reportLifecycle(record, action);
    } else if (type === 'image' || type === 'network' || type === 'volume') {
      this.generations[type] += 1;
    }
  }

  private reportLifecycle(record: Record<string, unknown>, action: unknown) {
    if (!this.onContainerLifecycle || typeof action !== 'string') return;
    if (!lifecycleContainerActions.has(action)) return;
    const actor =
      record.Actor && typeof record.Actor === 'object'
        ? (record.Actor as { ID?: unknown; Attributes?: unknown })
        : {};
    const id = actor.ID ?? record.id;
    if (typeof id !== 'string' || !id) return;
    const labels: Record<string, string> = {};
    if (actor.Attributes && typeof actor.Attributes === 'object') {
      for (const [key, value] of Object.entries(actor.Attributes)) {
        if (typeof value === 'string') labels[key] = value;
      }
    }
    try {
      this.onContainerLifecycle({
        id,
        action: action as DockerContainerLifecycleEvent['action'],
        labels,
      });
    } catch (error) {
      this.logger.warn(
        `A container lifecycle listener failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private invalidateAll() {
    for (const topic of dockerInventoryTopics) this.generations[topic] += 1;
  }

  private setWatching(watching: boolean) {
    if (this.watching === watching) return;
    this.watching = watching;
    // Reads from before a subscription or across a gap may have missed events.
    this.epoch += 1;
  }

  private retry(signal: AbortSignal, error?: unknown) {
    if (signal.aborted) return;
    this.failures += 1;
    if (!this.outage) {
      this.outage = true;
      const reason =
        error instanceof Error ? error.message : 'the stream ended';
      this.logger.warn(
        `Docker events stream unavailable (${reason}); inventory uses short-lived snapshots until it resumes.`,
      );
    }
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
