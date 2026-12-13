import { StringDecoder } from 'node:string_decoder';
import type { DockerContainerWatchEvent } from '../../contracts/docker-egress-networks.port';

const maxBufferedEventBytes = 1024 * 1024;
const retryBaseMs = 1_000;
const retryMaxMs = 30_000;
/** A stream that lived this long resets the retry backoff. */
const stableStreamMs = 5_000;

const containerActions = new Set(['create', 'start', 'die', 'destroy']);
const networkActions = new Set(['connect', 'disconnect']);

type Logger = { warn(message: string): void };

const record = (value: unknown) =>
  value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : undefined;

const text = (value: unknown) => (typeof value === 'string' ? value : null);

const eventTime = (event: Record<string, unknown>) => {
  if (typeof event.timeNano === 'number') {
    return new Date(Math.floor(event.timeNano / 1e6)).toISOString();
  }
  if (typeof event.time === 'number') {
    return new Date(event.time * 1000).toISOString();
  }
  return new Date().toISOString();
};

/**
 * Follows engine events for one container name. Network events name the
 * container only by id, so the watch remembers every id it has seen for the
 * name: the current container's, looked up on each subscription, and those of
 * containers created with the name since.
 */
export class DockerContainerEventWatch {
  private controller?: AbortController;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private failures = 0;
  private readonly containerIds = new Set<string>();

  constructor(
    private readonly containerName: string,
    private readonly open: (
      signal: AbortSignal,
    ) => Promise<NodeJS.ReadableStream>,
    private readonly lookupContainerId: () => Promise<string | null>,
    private readonly listener: (event: DockerContainerWatchEvent) => void,
    private readonly logger: Logger,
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
      if (performance.now() - connectedAt >= stableStreamMs) this.failures = 0;
      stream.removeListener('data', onData);
      destroy(stream);
      this.retry(signal, error);
    };
    const onAbort = () => finish();
    const onData = (chunk: Buffer | string) => {
      buffered += typeof chunk === 'string' ? chunk : decoder.write(chunk);
      let newline = buffered.indexOf('\n');
      while (newline !== -1) {
        this.apply(buffered.slice(0, newline));
        buffered = buffered.slice(newline + 1);
        newline = buffered.indexOf('\n');
      }
      if (buffered.length > maxBufferedEventBytes) {
        finish(new Error('Docker events stream sent an oversized event.'));
      }
    };
    stream.on('data', onData);
    stream.once('error', finish);
    stream.once('end', () => finish());
    stream.once('close', () => finish());
    signal.addEventListener('abort', onAbort, { once: true });

    try {
      const id = await this.lookupContainerId();
      if (id) this.containerIds.add(id);
    } catch (error) {
      this.logger.warn(
        `Could not look up container ${this.containerName}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (!ended && !signal.aborted) {
      this.emit({ type: 'resync', at: new Date().toISOString() });
    }
  }

  private apply(line: string) {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      // An unreadable event may be about this container.
      this.emit({ type: 'resync', at: new Date().toISOString() });
      return;
    }
    const event = record(parsed);
    if (!event) return;
    const type = event.Type ?? event.type;
    const action = text(event.Action ?? event.status);
    const actor = record(event.Actor);
    const attributes = record(actor?.Attributes) ?? {};
    const actorId = text(actor?.ID ?? event.id);
    if (!action || !actorId) return;
    const at = eventTime(event);

    if (type === 'container' && containerActions.has(action)) {
      if (attributes.name !== this.containerName) return;
      this.containerIds.add(actorId);
      this.emit({
        type: 'container',
        action: action as 'create' | 'start' | 'die' | 'destroy',
        containerId: actorId,
        at,
      });
      return;
    }
    if (type === 'network' && networkActions.has(action)) {
      const containerId = text(attributes.container);
      if (!containerId || !this.containerIds.has(containerId)) return;
      this.emit({
        type: 'network',
        action: action as 'connect' | 'disconnect',
        containerId,
        networkId: actorId,
        networkName: text(attributes.name),
        at,
      });
    }
  }

  private emit(event: DockerContainerWatchEvent) {
    try {
      this.listener(event);
    } catch (error) {
      this.logger.warn(
        `Container event listener for ${this.containerName} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private retry(signal: AbortSignal, error?: unknown) {
    if (signal.aborted) return;
    this.failures += 1;
    if (this.failures === 1) {
      const reason =
        error instanceof Error ? error.message : 'the stream ended';
      this.logger.warn(
        `Docker events for container ${this.containerName} stopped (${reason}); resubscribing.`,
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
  (stream as NodeJS.ReadableStream & { destroy?: () => void }).destroy?.();
}
