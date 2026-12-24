import {
  type AgentAccess,
  type AgentSession,
  type AgentStatus,
  backoffMs,
} from '@rebroid/agent-protocol';
import { EngineError } from '../contracts/engine-error';
import type { EngineInfo, EnginePorts } from '../contracts/engine-ports';
import { getErrorMessage } from '../engine/error-message';
import type { EngineTopic } from '../inventory/engine-events';
import { EngineInventory } from '../inventory/engine-inventory';
import { engineLogger } from '../log';
import {
  ENGINE_FEED,
  type EngineFrame,
  readEngineFrame,
} from './engine-frames';
import { remoteEnginePorts } from './remote-ports';

/** A feed that lasted this long starts the next backoff from the beginning. */
const STABLE_FEED_MS = 30_000;

const reasonMessages = {
  'agent-disconnected': "The host's agent is not connected.",
  'agent-incompatible': "The host's agent does not work with this version.",
  'agent-link-unavailable': 'The connection for host agents is not available.',
  'not-served': "The host's agent does not serve a container engine.",
  'connection-lost': 'The connection to the host was lost.',
  'protocol-error': 'The host sent an unexpected response.',
  'engine-unavailable': 'The container engine is unavailable.',
} as const;

export type RemoteEngineReasonCode = keyof typeof reasonMessages;

export interface RemoteEngineReason {
  code: RemoteEngineReasonCode;
  /** One short line that is safe to show. */
  message: string;
}

export type RemoteEngineState =
  | { state: 'disabled' }
  | { state: 'not-enrolled' }
  | { state: 'connecting' }
  | { state: 'connected'; since: Date; info: EngineInfo }
  | { state: 'unreachable'; since: Date; reason: RemoteEngineReason }
  | { state: 'unsupported'; reason: RemoteEngineReason };

type AbsentStatus = Exclude<AgentStatus['status'], 'connected'>;

const reasonOf = (
  code: RemoteEngineReasonCode,
  message: string = reasonMessages[code],
): RemoteEngineReason => ({ code, message });

const sameState = (left: RemoteEngineState, right: RemoteEngineState) =>
  JSON.stringify(left) === JSON.stringify(right);

/**
 * A host's container engine behind its agent. The agent's feed says how the
 * engine is and which lists changed; everything else is a call.
 */
export class RemoteEngineHost {
  readonly ports: EnginePorts;
  readonly inventory: EngineInventory;
  readonly #logger = engineLogger(RemoteEngineHost.name);
  readonly #listeners = new Set<(state: RemoteEngineState) => void>();
  #state: RemoteEngineState = { state: 'disabled' };
  /** Ends what `start` began; null while stopped. */
  #leave: (() => void) | null = null;
  #session: AgentSession | null = null;
  /** Ends the feed, or the wait before it is opened again. */
  #endFeed: () => void = () => undefined;
  /** Feeds in a row that ended early. */
  #failedFeeds = 0;
  /** Counts the changes sent from here. */
  #revision = 0;
  /** Counts the feeds. What an earlier one said does not hold for the next. */
  #epoch = 0;
  readonly #changes: Record<EngineTopic, number> = {
    container: 0,
    image: 0,
    network: 0,
    volume: 0,
  };

  constructor(
    readonly hostId: string,
    private readonly agents: AgentAccess,
  ) {
    const ports = remoteEnginePorts({
      sessionOf: () => this.#connectedSession(),
      onOwnChange: () => {
        this.#revision += 1;
      },
    });
    this.ports = ports;
    this.inventory = new EngineInventory({
      containers: () => ports.containers.list(hostId),
      managedContainers: async () => {
        const containers = await ports.containers.list(hostId);
        return containers
          .filter(({ managed }) => managed)
          .map(({ id, shortId, names, state, status }) => ({
            id,
            name: names[0] ?? shortId,
            state,
            status,
          }));
      },
      images: () => ports.images.list(hostId),
      networks: () => ports.networks.list(hostId),
      volumes: () => ports.volumes.list(hostId),
      revision: () => this.#revision,
      // Only a feed that says the engine is connected also reports its changes.
      version: (topics) =>
        this.#state.state === 'connected'
          ? [this.#epoch, ...topics.map((topic) => this.#changes[topic])].join(
              ':',
            )
          : null,
    });
  }

  state(): RemoteEngineState {
    return this.#state;
  }

  /** Tells every new state. Returns how to stop that. */
  subscribe(listener: (state: RemoteEngineState) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  start(): void {
    if (this.#leave) return;
    this.#leave = () => undefined;
    this.#leave = this.agents.accept(this.hostId, (status) =>
      this.#onStatus(status),
    );
  }

  stop(): void {
    if (!this.#leave) return;
    this.#leave();
    this.#leave = null;
    this.#session = null;
    this.#lose({ state: 'disabled' });
  }

  #connectedSession(): AgentSession {
    const state = this.#state;
    if (this.#session && state.state === 'connected') return this.#session;
    throw new EngineError(
      state.state === 'unsupported' ? 'unsupported' : 'unavailable',
      'reason' in state ? state.reason.message : undefined,
    );
  }

  #onStatus(status: AgentStatus) {
    if (status.status !== 'connected') {
      this.#session = null;
      this.#lose(this.#withoutAgent(status.status));
      return;
    }
    const { session } = status;
    // Said again when a second agent of this host was refused.
    if (session === this.#session) return;
    if (this.#session && this.#state.state !== 'unsupported')
      this.#lose(this.#unreachable('agent-disconnected'));
    // A listener may have stopped the host.
    if (!this.#leave) return;
    this.#session = session;
    this.#failedFeeds = 0;
    if (!session.services.includes('engine')) {
      this.#lose({ state: 'unsupported', reason: reasonOf('not-served') });
      return;
    }
    // The feed says soon whether it is still out of reach.
    if (this.#state.state !== 'unreachable')
      this.#setState({ state: 'connecting' });
    if (this.#session === session) this.#watch(session);
  }

  #withoutAgent(status: AbsentStatus): RemoteEngineState {
    switch (status) {
      case 'not-enrolled':
      case 'connecting':
        return { state: status };
      case 'incompatible':
        return {
          state: 'unsupported',
          reason: reasonOf('agent-incompatible'),
        };
      case 'disconnected':
        return this.#unreachable('agent-disconnected');
      case 'link-unavailable':
        return this.#unreachable('agent-link-unavailable');
    }
  }

  #watch(session: AgentSession) {
    const openedAt = performance.now();
    let isOpen = true;
    this.#epoch += 1;
    const reopen = (code: RemoteEngineReasonCode) => {
      if (performance.now() - openedAt >= STABLE_FEED_MS) this.#failedFeeds = 0;
      this.#failedFeeds += 1;
      this.#lose(this.#unreachable(code));
      if (this.#session !== session) return;
      const timer = setTimeout(
        () => this.#watch(session),
        backoffMs(this.#failedFeeds),
      );
      this.#endFeed = () => clearTimeout(timer);
    };
    const end = session.watch(ENGINE_FEED, {
      frame: (line) => {
        if (!isOpen) return;
        let frame: EngineFrame | null;
        try {
          frame = readEngineFrame(line);
        } catch {
          this.#logger.warn(
            `The agent of host ${this.hostId} sent an engine line of a wrong form.`,
          );
          reopen('protocol-error');
          return;
        }
        if (frame) this.#onFrame(frame);
      },
      closed: () => {
        if (isOpen) reopen('connection-lost');
      },
    });
    this.#endFeed = () => {
      isOpen = false;
      end();
    };
  }

  #onFrame(frame: EngineFrame) {
    if (frame.type === 'changed') {
      for (const topic of frame.topics) this.#changes[topic] += 1;
      return;
    }
    if (frame.state === 'unreachable') {
      // An `EngineError` makes the agent's text one short line.
      const { message } = new EngineError('unavailable', frame.message);
      this.#setState(this.#unreachable('engine-unavailable', message));
      return;
    }
    const { info } = frame;
    const current = this.#state;
    const since = current.state === 'connected' ? current.since : new Date();
    this.#setState({ state: 'connected', since, info });
  }

  /** `since` stays while it is out of reach, whatever the reason. */
  #unreachable(
    code: RemoteEngineReasonCode,
    message?: string,
  ): RemoteEngineState {
    const current = this.#state;
    const since = current.state === 'unreachable' ? current.since : new Date();
    return { state: 'unreachable', since, reason: reasonOf(code, message) };
  }

  /** Ends the feed. */
  #lose(next: RemoteEngineState) {
    this.#endFeed();
    this.#endFeed = () => undefined;
    this.#setState(next);
  }

  #setState(next: RemoteEngineState) {
    // A listener may have stopped the host.
    if (!this.#leave && next.state !== 'disabled') return;
    if (sameState(this.#state, next)) return;
    this.#state = next;
    for (const listener of this.#listeners) {
      try {
        listener(next);
      } catch (error) {
        this.#logger.error(
          `A listener for host ${this.hostId} failed: ${getErrorMessage(error, 'Unknown error')}`,
        );
      }
    }
  }
}
