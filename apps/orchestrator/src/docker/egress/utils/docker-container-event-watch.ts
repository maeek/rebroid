import { EngineEventStream } from '@rebroid/engine-adapter';
import type { DockerContainerWatchEvent } from '../../contracts/docker-egress-networks.port';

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
  private readonly stream: EngineEventStream;
  private readonly containerIds = new Set<string>();

  constructor(
    private readonly containerName: string,
    open: (signal: AbortSignal) => Promise<NodeJS.ReadableStream>,
    private readonly lookupContainerId: () => Promise<string | null>,
    private readonly listener: (event: DockerContainerWatchEvent) => void,
    private readonly logger: Logger,
  ) {
    this.stream = new EngineEventStream(open, {
      opened: (isOpen) => void this.resync(isOpen),
      line: (line) => this.apply(line),
      lost: (reason, failures) => {
        if (failures > 1) return;
        this.logger.warn(
          `Docker events for container ${this.containerName} stopped (${reason}); resubscribing.`,
        );
      },
    });
  }

  start() {
    this.stream.start();
  }

  stop() {
    this.stream.stop();
  }

  /** Whatever happened before the subscription went unseen, so the listener looks again. */
  private async resync(isOpen: () => boolean) {
    try {
      const id = await this.lookupContainerId();
      if (id) this.containerIds.add(id);
    } catch (error) {
      this.logger.warn(
        `Could not look up container ${this.containerName}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (isOpen()) {
      this.emit({ type: 'resync', at: new Date().toISOString() });
    }
  }

  private apply(line: string) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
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
}
