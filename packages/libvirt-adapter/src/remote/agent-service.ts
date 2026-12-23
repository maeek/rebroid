import {
  type AgentService,
  MAX_LINE_BYTES,
  MAX_MESSAGE_BYTES,
  servedOperation,
  type ServedOperation,
} from '@rebroid/agent-protocol';
import { rawErrorDetail } from '../connection/error-mapping';
import type { HostState } from '../contracts/libvirt-host';
import type { HostSnapshot } from '../contracts/libvirt-inventory.port';
import type { LibvirtHost } from '../libvirt-host';
import { adapterLogger } from '../log';
import { libvirtOperations } from '../operations/libvirt-operations';
import { hostIdOf, portMethodOf, wireNameOf } from '../operations/port-methods';
import { INVENTORY_FEED, type InventoryFrame } from './inventory-frames';
import { encodeLibvirtError } from './wire-errors';

const logger = adapterLogger('LibvirtAgentService');

/** What the feed says about a state. A host that is served has been started, so the other states do not occur. */
const hostFrame = (state: HostState): InventoryFrame | null => {
  switch (state.state) {
    case 'connected':
      return { type: 'host', state: 'connected', info: state.info };
    case 'connecting':
    case 'unreachable':
    case 'unsupported':
      return { type: 'host', state: state.state, reason: state.reason };
    default:
      return null;
  }
};

const snapshotFrames = (snapshot: HostSnapshot): InventoryFrame[] => [
  ...snapshot.machines.map((machine) => ({
    type: 'machine' as const,
    machine,
  })),
  ...snapshot.networks.map((network) => ({
    type: 'network' as const,
    network,
  })),
  ...snapshot.pools.map((pool) => ({ type: 'pool' as const, pool })),
];

/** Whether the reader takes a snapshot of this size: a longer one would end the feed. */
const fitsLimits = (frames: readonly InventoryFrame[]): boolean => {
  let total = 0;
  for (const frame of frames) {
    const bytes = Buffer.byteLength(JSON.stringify(frame));
    total += bytes;
    if (bytes > MAX_LINE_BYTES || total > MAX_MESSAGE_BYTES) return false;
  }
  return true;
};

const feedOf =
  (host: LibvirtHost) =>
  (send: (frame: InventoryFrame) => void, signal: AbortSignal): void => {
    let reading = 0;
    const sendSnapshot = async () => {
      const current = ++reading;
      send({ type: 'resynced' });
      let parts: InventoryFrame[] = [];
      let error: unknown = null;
      try {
        parts = snapshotFrames(
          await host.ports.inventory.readHostSnapshot(host.hostId, signal),
        );
        if (!fitsLimits(parts)) throw new Error('The snapshot is too large.');
      } catch (cause) {
        error = cause;
      }
      // A newer `resynced` was sent meanwhile: these parts would count as its own.
      if (signal.aborted || current !== reading) return;
      if (error) {
        logger.warn(`Reading the snapshot failed: ${rawErrorDetail(error)}`);
      } else {
        parts.forEach(send);
      }
      send({
        type: 'snapshot',
        error: error ? encodeLibvirtError(error) : null,
      });
    };
    const sendState = (state: HostState) => {
      const frame = hostFrame(state);
      if (frame) send(frame);
    };
    const stop = host.subscribe((event) => {
      if (event.type === 'state') {
        sendState(event.state);
        return;
      }
      const { change } = event;
      if (change.kind === 'resynced') {
        void sendSnapshot();
      } else if ('uuid' in change) {
        const { kind, uuid } = change;
        send({ type: 'change', kind, uuid, change: change.change });
      }
    });
    signal.addEventListener('abort', stop, { once: true });
    const state = host.state();
    sendState(state);
    if (state.state === 'connected') void sendSnapshot();
  };

/** What an agent serves for `host`. */
export const libvirtAgentService = (host: LibvirtHost): AgentService => {
  const isOwn = (first: unknown) => hostIdOf(first) === host.hostId;
  const operations: Record<string, ServedOperation> = {
    [INVENTORY_FEED]: { kind: 'feed', feed: feedOf(host) },
  };
  for (const [port, methods] of Object.entries(libvirtOperations)) {
    for (const [method, spec] of Object.entries(methods)) {
      operations[wireNameOf(port, method)] = servedOperation(
        spec,
        portMethodOf(host.ports, port, method),
        isOwn,
      );
    }
  }
  return { name: 'libvirt', operations, encodeError: encodeLibvirtError };
};
