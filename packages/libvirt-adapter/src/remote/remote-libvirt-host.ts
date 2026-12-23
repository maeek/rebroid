import {
  type AgentAccess,
  type AgentSession,
  type AgentStatus,
  backoffMs,
  claimForHost,
} from '@rebroid/agent-protocol';
import { abortable } from '../connection/abortable';
import { STABLE_CONNECTION_MS } from '../connection/backoff';
import { rawErrorDetail } from '../connection/error-mapping';
import { safeReason } from '../connection/host-reasons';
import { sameState } from '../connection/host-state';
import { LibvirtAdapterError } from '../contracts/libvirt-error';
import type {
  HostId,
  HostReasonCode,
  HostState,
  SafeReason,
} from '../contracts/libvirt-host';
import type { InventoryChange } from '../contracts/libvirt-inventory-events.port';
import type {
  LibvirtHost,
  LibvirtHostEvent,
  LibvirtPorts,
} from '../libvirt-host';
import { adapterLogger, type AdapterLogger } from '../log';
import {
  INVENTORY_FEED,
  type InventoryFrame,
  readInventoryFrame,
} from './inventory-frames';
import { PendingSnapshot } from './pending-snapshot';
import { remoteLibvirtPorts } from './remote-ports';
import { decodeLibvirtError, oneLine } from './wire-errors';

type AbsentState = Exclude<HostState['state'], 'disabled' | 'connected'>;
type AbsentStatus = Exclude<AgentStatus['status'], 'connected'>;

const statesWithoutAgent: Readonly<
  Record<AbsentStatus, { state: AbsentState; code?: HostReasonCode }>
> = {
  'not-enrolled': { state: 'not-enrolled' },
  connecting: { state: 'connecting' },
  disconnected: { state: 'unreachable', code: 'agent-disconnected' },
  incompatible: { state: 'unsupported', code: 'agent-incompatible' },
  'link-unavailable': { state: 'unreachable', code: 'agent-link-unavailable' },
};

/**
 * A host's daemon behind its agent. The agent's inventory feed says how the
 * daemon is and what changes on it; everything else is a call.
 */
export class RemoteLibvirtHost implements LibvirtHost {
  readonly ports: LibvirtPorts;
  readonly #logger: AdapterLogger;
  readonly #listeners = new Set<(event: LibvirtHostEvent) => void>();
  #state: HostState = { state: 'disabled' };
  /** Ends what `start` began; null while stopped. */
  #leave: (() => void) | null = null;
  #session: AgentSession | null = null;
  /** Ends the feed, or the wait before it is opened again. */
  #endFeed: () => void = () => undefined;
  /** Feeds in a row that ended early. */
  #failedFeeds = 0;
  /** Whether listeners heard `resynced` and no `disconnected` since. */
  #synced = false;
  #snapshot: PendingSnapshot | null = null;
  /** The snapshot for listeners that ask for one while they hear `resynced`. */
  #offered: PendingSnapshot | null = null;

  constructor(
    readonly hostId: HostId,
    private readonly agents: AgentAccess,
  ) {
    this.#logger = adapterLogger(`LibvirtHost[${hostId}]`);
    const ports = remoteLibvirtPorts(hostId, () => {
      if (!this.#session || this.#state.state !== 'connected') {
        throw new LibvirtAdapterError('HostUnavailable');
      }
      return this.#session;
    });
    this.ports = {
      ...ports,
      inventory: {
        ...ports.inventory,
        readHostSnapshot: (id, signal) => {
          if (!this.#offered) {
            return ports.inventory.readHostSnapshot(id, signal);
          }
          const { result } = this.#offered;
          return signal ? abortable(result, signal) : result;
        },
      },
    };
  }

  state(): HostState {
    return this.#state;
  }

  subscribe(listener: (event: LibvirtHostEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    if (this.#leave) return;
    this.#leave = () => undefined;
    this.#leave = this.agents.accept(this.hostId, (status) =>
      this.#onStatus(status),
    );
  }

  async stop(): Promise<void> {
    if (!this.#leave) return;
    this.#leave();
    this.#leave = null;
    this.#session = null;
    this.#lose({ state: 'disabled' });
  }

  #onStatus(status: AgentStatus) {
    if (status.status !== 'connected') {
      const { state, code } = statesWithoutAgent[status.status];
      this.#session = null;
      this.#lose(this.#absent(state, code && safeReason(code)));
      return;
    }
    // Said again when a second agent of this host was refused.
    if (status.session === this.#session) return;
    if (this.#session) {
      this.#lose(this.#absent('unreachable', safeReason('agent-disconnected')));
    }
    if (this.#state.state === 'disabled') {
      this.#setState(this.#absent('connecting'));
    }
    this.#session = status.session;
    this.#failedFeeds = 0;
    this.#watch(status.session);
  }

  #watch(session: AgentSession) {
    const openedAt = performance.now();
    let open = true;
    const reopen = (code: HostReasonCode) => {
      if (performance.now() - openedAt >= STABLE_CONNECTION_MS) {
        this.#failedFeeds = 0;
      }
      this.#failedFeeds += 1;
      this.#lose(this.#absent('unreachable', safeReason(code)));
      if (this.#session !== session) return;
      const timer = setTimeout(
        () => this.#watch(session),
        backoffMs(this.#failedFeeds),
      );
      this.#endFeed = () => clearTimeout(timer);
    };
    const end = session.watch(INVENTORY_FEED, {
      frame: (line) => {
        if (!open) return;
        let frame: InventoryFrame | null;
        try {
          frame = readInventoryFrame(line);
        } catch {
          this.#logger.warn(
            'The agent sent an inventory line of a wrong form.',
          );
          reopen('protocol-error');
          return;
        }
        if (frame) this.#onFrame(frame);
      },
      closed: () => {
        if (open) reopen('connection-lost');
      },
    });
    this.#endFeed = () => {
      open = false;
      end();
    };
  }

  #onFrame(frame: InventoryFrame) {
    switch (frame.type) {
      case 'host':
        if (frame.state === 'connected') {
          const { info } = frame;
          this.#setState({ state: 'connected', since: new Date(), info });
        } else {
          this.#tellDisconnected();
          const { state, reason } = frame;
          this.#setState(
            this.#absent(
              state,
              reason && safeReason(reason.code, oneLine(reason.message)),
            ),
          );
        }
        return;
      case 'resynced':
        this.#onResynced();
        return;
      case 'machine':
      case 'network':
      case 'pool':
        claimForHost(frame, this.hostId);
        this.#snapshot?.add(frame);
        return;
      case 'snapshot':
        if (frame.error) this.#snapshot?.fail(decodeLibvirtError(frame.error));
        else this.#snapshot?.complete();
        this.#snapshot = null;
        return;
      case 'change': {
        const { kind, uuid, change } = frame;
        this.#tell({ hostId: this.hostId, kind, uuid, change });
      }
    }
  }

  #onResynced() {
    this.#dropSnapshot();
    const snapshot = new PendingSnapshot();
    this.#snapshot = snapshot;
    this.#synced = true;
    this.#offered = snapshot;
    this.#tell({ hostId: this.hostId, kind: 'resynced' });
    this.#offered = null;
  }

  #dropSnapshot() {
    this.#snapshot?.fail(new LibvirtAdapterError('ConnectionLost'));
    this.#snapshot = null;
  }

  #tellDisconnected() {
    this.#dropSnapshot();
    if (!this.#synced) return;
    this.#synced = false;
    this.#tell({ hostId: this.hostId, kind: 'disconnected' });
  }

  #tell(change: InventoryChange) {
    this.#emit({ type: 'change', change });
  }

  /** Ends the feed and what it kept current. */
  #lose(next: HostState) {
    this.#endFeed();
    this.#endFeed = () => undefined;
    this.#tellDisconnected();
    this.#setState(next);
  }

  /** `since` stays while the same problem continues. */
  #absent(state: AbsentState, reason?: SafeReason): HostState {
    const current = this.#state;
    const since = current.state === state ? current.since : new Date();
    return { state, since, reason };
  }

  #setState(next: HostState) {
    // A listener that heard `disconnected` may have stopped the host.
    if (!this.#leave && next.state !== 'disabled') return;
    if (sameState(this.#state, next)) return;
    this.#state = next;
    this.#emit({ type: 'state', state: next });
  }

  #emit(event: LibvirtHostEvent) {
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch (error) {
        this.#logger.error(`Host listener failed: ${rawErrorDetail(error)}`);
      }
    }
  }
}
