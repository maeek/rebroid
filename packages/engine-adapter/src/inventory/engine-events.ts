import { EngineEventStream } from './engine-event-stream';

export type EngineTopic = 'container' | 'image' | 'network' | 'volume';

export const engineTopics: readonly EngineTopic[] = [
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
export class EngineEvents {
  private epoch = 0;
  private watching = false;
  private readonly generations: Record<EngineTopic, number> = {
    container: 0,
    image: 0,
    network: 0,
    volume: 0,
  };
  private readonly stream: EngineEventStream;
  private outage = false;

  constructor(
    open: (signal: AbortSignal) => Promise<NodeJS.ReadableStream>,
    private readonly logger: Logger,
  ) {
    this.stream = new EngineEventStream(open, {
      opened: () => this.opened(),
      line: (text) => this.apply(text),
      lost: (reason) => this.lost(reason),
    });
  }

  get isWatching() {
    return this.watching;
  }

  /**
   * Identifies the Docker state for the topics while subscribed. It changes when
   * an event for one of them arrives or the subscription restarts, and is null
   * while not subscribed, when callers fall back to time-based expiry.
   */
  version(topics: readonly EngineTopic[]) {
    if (!this.watching) return null;
    return [this.epoch, ...topics.map((topic) => this.generations[topic])].join(
      ':',
    );
  }

  start() {
    this.stream.start();
  }

  stop() {
    this.stream.stop();
    this.setWatching(false);
  }

  private opened() {
    if (this.outage) {
      this.outage = false;
      this.logger.log(
        'Docker events stream resumed; inventory is watched again.',
      );
    }
    this.setWatching(true);
  }

  private lost(reason: string) {
    this.setWatching(false);
    if (this.outage) return;
    this.outage = true;
    this.logger.warn(
      `Docker events stream unavailable (${reason}); inventory uses short-lived snapshots until it resumes.`,
    );
  }

  private apply(text: string) {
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
    } else if (type === 'image' || type === 'network' || type === 'volume') {
      this.generations[type] += 1;
    }
  }

  private invalidateAll() {
    for (const topic of engineTopics) this.generations[topic] += 1;
  }

  private setWatching(watching: boolean) {
    if (this.watching === watching) return;
    this.watching = watching;
    // Reads from before a subscription or across a gap may have missed events.
    this.epoch += 1;
  }
}
